/**
 * threads.js — スレッドのスケジューラー（ADR-048 段階 1。JavaVisualizer の src/engine/threads.js（ADR-023）を写して C++ 用に直したもの）
 *
 * 評価器はジェネレーター（ADR-016）なので、スレッドごとに駆動役（共通コアの Trampoline）を持ち、止まる所で合図（BLOCK）を
 * yield して切り替える。切り替える順（★3 案 a。Go・Rust・Java と同じ）：
 * - 動いているスレッドは、止まる所（終わっていないスレッドの join・sleep_for・取れない mutex・スレッドの終わり）まで動き続ける。
 *   std::thread を作っても切り替えない
 * - 止まったら、動ける列（先入れ先出し）の先頭へ移る。列には、作ったスレッドと、待ちが解けたスレッドが、その順に並ぶ
 * - sleep_for は仮の時計（本当には待たない）。動けるスレッドがなくなったら、時計をいちばん早い目覚ましまで進める
 * - **main が終わったら、ほかのスレッドが途中でも、プログラム全体が終わる**（本物と同じ。Java と違う。★5 案 a）
 * - 誰も動けず目覚ましもなければデッドロック（本物は止まったまま返らない。どのスレッドが何を待っているかの説明で終える）
 *
 * 段階 2（ADR-048 の追記）：condition_variable の wait・notify、future の get・wait、scoped_lock・std::lock（複数の mutex）。
 *
 * Java との違い：スレッドの中で捕まえない例外・未定義動作は、プログラム全体を止める（そのまま投げる）。
 * 同じスレッドが同じ mutex をもう一度 lock する・持っていない mutex を unlock するのは未定義動作として止める。
 *
 * 記録（FlowRecorder）には、2 つ目のスレッドを作ったときに流れを足し（addFlow）、切り替えるたびに switchFlow で知らせる。
 * スレッドを使わないプログラムは、流れを足さないので、トレースは今までと同じ。
 *
 * sort・set・map・priority_queue の比べ方の関数は入れ子の駆動役で動くので、その中では止まれない（★6 案 a）。止まる必要が出たら、
 * まだ対応していない形のエラーにする（相手がもう終わっている join・空いている mutex なら、止まらないので動く）。
 * for_each・count_if などに渡した関数（ADR-045）は、同じ駆動役で動くので止まれる。
 */
import { Trampoline, PAUSE } from 'js-interpreter/core';
import { CCompileError, CRuntimeError } from './errors.js';
import { RaceDetector } from './race.js';

/** 止まる合図（評価器が yield する。ジェネレーターでない物） */
export const BLOCK = Object.freeze({ threadBlock: true });
const onSignal = (v) => (v === BLOCK ? PAUSE : undefined);

/** 誰も動けない（デッドロック）。waiting は待っているスレッド */
export class DeadlockError extends Error {
  constructor(waiting) {
    super('deadlock');
    this.waiting = waiting;
  }
}

export class Threads {
  /**
   * @param {object} rt 実行時の状態（recorder・temps を使う）
   * @param {{ race: (r: object) => void }} hooks race：データ競合を見つけた（未定義動作として止める）
   */
  constructor(rt, hooks) {
    this.rt = rt;
    this.hooks = hooks;
    /** @type {object[]} 全部のスレッド（main を含む。作った順） */
    this.list = [];
    this.queue = [];
    this.cur = null;
    this.main = null;
    this.now = 0;
    this.timers = [];
    this.seq = 0;
    /** thread 1・thread 2…の次の番号（ThreadSanitizer の T1・T2 と同じく、作った順。main は数えない。★4） */
    this.nextNum = 1;
    /** 2 つ目のスレッドを作ったら true（記録に流れを足した） */
    this.flowsOn = false;
    /** mutex の型の書き方（C の pthread は段階 3。ADR-048 の追記） */
    this.mx = rt.ast?.lang === 'c' ? 'pthread_mutex_t' : 'std::mutex';
    this.mxEn = rt.ast?.lang === 'c' ? 'pthread mutex' : 'std::mutex';
    /** データ競合（★2 案 a） */
    this.race = new RaceDetector((r) => {
      rt.recorder.noteRace?.(r);
      hooks.race(r);
    });
  }

  /** main のスレッド（gen）から動かす。main が終わったら戻る（ほかのスレッドは、途中でもそこで終わる） */
  run(gen) {
    const main = this.main = { id: 1, num: 0, name: 'main', kind: 'main', state: 'running', wait: null, createdAt: null,
      t: new Trampoline(gen), joiners: [], temps: null, cancel: null };
    this.list.push(main);
    this.cur = main;
    for (;;) {
      const th = this.cur;
      const out = th.t.run(onSignal);   // 捕まえない例外・未定義動作は、どのスレッドのものでもプログラム全体を止める（そのまま投げる）
      if (out.done) {
        this.#finish(th);
        if (th === main) return out.value;
      }
      let next = this.queue.shift();
      while (!next && this.#advance()) next = this.queue.shift();
      if (!next) throw new DeadlockError(this.list.filter(x => x.state === 'waiting'));
      this.#switchTo(next, th);
    }
  }

  /** main が終わったときに、まだ終わっていないスレッド（detach したもの。★5 案 a の注意） */
  unfinished() {
    return this.list.filter(x => x !== this.main && x.state !== 'done');
  }

  #switchTo(next, prev) {
    if (next === prev) {   // sleep_for(0) などで、止まったスレッドがすぐ動ける列の先頭に戻った
      next.state = 'running';
      next.wait = next.cancel = null;
      if (this.flowsOn) this.rt.recorder.updateFlow();
      return;
    }
    // 一時的なオブジェクトの一覧は、スレッドごと（文の途中で止まったスレッドの一時的なオブジェクトを、ほかのスレッドが壊さない）
    prev.temps = this.rt.temps;
    this.rt.temps = next.temps;
    next.state = 'running';
    next.wait = null;
    next.cancel = null;
    this.cur = next;
    if (this.flowsOn) this.rt.recorder.switchFlow(next, prev);
  }

  #finish(th) {
    th.state = 'done';
    th.wait = null;
    this.race.release(th, th);   // join で受け取る時計
    for (const j of th.joiners) this.#wake(j);
    th.joiners = [];
    if (this.flowsOn) this.rt.recorder.updateFlow();
  }

  /** 待っているスレッドを、動ける列の後ろに入れる */
  #wake(th) {
    if (th.state !== 'waiting') return;
    th.cancel?.();
    th.cancel = null;
    th.state = 'runnable';
    th.wait = null;
    this.queue.push(th);
    if (this.flowsOn) this.rt.recorder.updateFlow();
  }

  /** 時計をいちばん早い目覚ましまで進めて、その時刻のスレッドを、眠った順に起こす。目覚ましがなければ false */
  #advance() {
    if (!this.timers.length) return false;
    this.timers.sort((a, b) => a.when - b.when || a.seq - b.seq);
    const when = this.timers[0].when;
    if (when > this.now) this.now = when;
    while (this.timers.length && this.timers[0].when <= this.now) this.#wake(this.timers.shift().th);
    return true;
  }

  /**
   * std::thread を作る：動ける列の後ろに入れる（切り替えない）。2 つ目のスレッドから記録に流れを足す。
   * body(th) はスレッドの本体のジェネレーター、label は作った所の変数の名前（a・ts[0]。見出しに添える。★4 案 a）
   */
  spawn(body, loc, label = null) {
    const rec = this.rt.recorder;
    if (!this.flowsOn) {
      this.flowsOn = true;
      rec.addFlow(this.main);
      rec.switchFlow(this.main, null);
    }
    const num = this.nextNum++;
    const th = { id: this.list.length + 1, num, name: label ? `thread ${num} (${label})` : `thread ${num}`, kind: 'thread', state: 'runnable',
      wait: null, createdAt: loc, t: null, joiners: [], temps: [], cancel: null, detached: false };
    th.t = new Trampoline(body(th));
    this.list.push(th);
    this.race.fork(this.cur, th);
    rec.addFlow(th);
    this.queue.push(th);
    return th;
  }

  /** 見出しの変数の名前を、あとから付ける（vector<thread> の emplace_back は、入れた所で名前が決まる） */
  rename(th, label) {
    th.name = `thread ${th.num} (${label})`;
    if (this.flowsOn) this.rt.recorder.updateFlow();
  }

  /** 今のスレッドを止める（wait は待ちの説明、cancel は待ちをやめるときの片付け）。入れ子の駆動役の中なら、まだ対応していない形のエラー */
  *#block(wait, loc, cancel) {
    const me = this.cur;
    me.state = 'waiting';
    me.wait = wait;
    me.cancel = cancel;
    if (this.flowsOn) this.rt.recorder.updateFlow();
    try {
      yield BLOCK;
    } catch (e) {
      // 入れ子の駆動役（sort などの比べ方の関数）は止まれない（★6 案 a）
      if (e instanceof Error && e.message.startsWith('評価器の誤り：ジェネレーターでない物を yield した')) {
        cancel?.();
        me.state = 'running';
        me.wait = null;
        me.cancel = null;
        if (this.flowsOn) this.rt.recorder.updateFlow();
        throw new CCompileError('sort・set・map・priority_queue の比べ方の関数の中では、まだスレッドを止められません（比べ方の中で mutex・join・sleep_for を使わないように書き直します）', loc,
          'blocking a thread inside a comparison function called by the library is not supported yet');
      }
      throw e;
    }
  }

  /** t.join()：相手が終わるまで待つ */
  *join(th, loc) {
    if (th.state !== 'done') {
      const me = this.cur;
      th.joiners.push(me);
      yield* this.#block(`join ${th.name}`, loc, () => { th.joiners = th.joiners.filter(x => x !== me); });
    }
    this.race.acquire(this.cur, th);
  }

  /** t.detach()：待たない（main が終わったら、途中でも終わる） */
  detach(th) {
    th.detached = true;
  }

  /** std::this_thread::sleep_for：仮の時計で眠る（ミリ秒。ほかのスレッドが動ける） */
  *sleep(ms, loc, label = `sleep_for ${ms} ms`) {
    const timer = { when: this.now + Math.max(ms, 0), seq: this.seq++, th: this.cur };
    this.timers.push(timer);
    yield* this.#block(label, loc, () => { this.timers = this.timers.filter(x => x !== timer); });
  }

  /**
   * m.lock()（lock_guard・unique_lock も）。m は mutex の情報 { owner, waiters, name }。
   * ほかのスレッドが持っていれば、手放されるまで待つ（手放したスレッドが、待っている列の先頭に渡す）
   */
  *lock(m, loc) {
    const me = this.cur;
    if (m.owner === me) {
      throw new CRuntimeError('other', `${me.name} が、自分で lock している mutex ${m.name} を、もう一度 lock しました（${this.mx} は同じスレッドが 2 回 lock できません。未定義動作で、本物では止まったまま返らないことがあります）`, loc,
        `${this.mxEn} '${m.name}' locked twice by the same thread (resource deadlock would occur)`);
    }
    if (m.owner === null) m.owner = me;
    else {
      m.waiters.push(me);
      yield* this.#block(`lock ${m.name} (held by ${m.owner.name})`, loc, () => { m.waiters = m.waiters.filter(x => x !== me); });
    }
    this.race.acquire(me, m);
  }

  /** m.try_lock()：取れれば true（待たない） */
  tryLock(m, loc) {
    const me = this.cur;
    if (m.owner === me) {
      throw new CRuntimeError('other', `${me.name} が、自分で lock している mutex ${m.name} に ${this.mx === 'std::mutex' ? 'try_lock' : 'pthread_mutex_trylock'} を使いました（${this.mx} では未定義動作です）`, loc,
        `${this.mxEn} '${m.name}' try_lock by the thread that owns it`);
    }
    if (m.owner !== null) return false;
    m.owner = me;
    this.race.acquire(me, m);
    return true;
  }

  /** m.unlock()：持っていなければ未定義動作。待っている列の先頭に渡す */
  unlock(m, loc) {
    const me = this.cur;
    if (m.owner !== me) {
      throw new CRuntimeError('other', m.owner === null
        ? `lock していない mutex ${m.name} を unlock しました（未定義動作です）`
        : `${me.name} が、${m.owner.name} の lock している mutex ${m.name} を unlock しました（unlock できるのは lock したスレッドだけです。未定義動作です）`, loc,
      `unlock of ${this.mxEn} '${m.name}' not owned by the current thread`);
    }
    this.race.release(me, m);
    const next = m.waiters.shift();
    m.owner = next ?? null;
    if (next) this.#wake(next);
    else if (m.freeWaiters?.length) for (const th of m.freeWaiters.splice(0)) this.#wake(th);   // まとめて lock するのを待っているスレッド（段階 2）：空いたので、やり直す
  }

  /**
   * cv.wait(lk)（段階 2）：m を手放して cv の列で待ち、notify されたら m を取り直す（取り直すまでは、ふつうの lock の待ち）。
   * ★7 案 a：待ち始めた順に起きる。★8 案 a：notify がなければ起きない（偽りの目覚めはない）。
   * cv は { waiters, name, onChange }。m を持っていることは、呼ぶ側が確かめる
   */
  *cvWait(cv, m, loc, onUnlock) {
    const me = this.cur;
    this.unlock(m, loc);
    onUnlock?.();   // 手放した mutex の見え方を直す（呼ぶ側の値）
    cv.waiters.push(me);
    cv.onChange?.();
    yield* this.#block(`${this.mx === 'std::mutex' ? 'notify' : 'signal'} ${cv.name}`, loc, () => { cv.waiters = cv.waiters.filter(x => x !== me); cv.onChange?.(); });
    yield* this.lock(m, loc);
  }

  /** cv.notify_one()・notify_all()：待っている列の先頭（all ならすべて）を、動ける列の後ろへ */
  notify(cv, all) {
    const list = all ? cv.waiters.splice(0) : cv.waiters.splice(0, 1);
    for (const th of list) this.#wake(th);
    cv.onChange?.();
  }

  /**
   * f.get()・f.wait()（段階 2）：共有の状態 s に結果が入るまで待つ。結果を入れたスレッドの書き込みは、受け取ったあとに見える
   * （set_value・タスクの終わり → get を同期として扱う。TSan と同じ）
   */
  *futureWait(s, label, loc) {
    if (!s.done) {
      const me = this.cur;
      s.waiters.push(me);
      yield* this.#block(`get ${label}${s.task ? ` (${s.task.name})` : ''}`, loc, () => { s.waiters = s.waiters.filter(x => x !== me); });
    }
    this.race.acquire(this.cur, s);
  }

  /** 共有の状態 s に結果が入った（set_value・タスクの終わり・壊れた promise）：待っているスレッドをみな起こす */
  futureSet(s) {
    s.done = true;
    this.race.release(this.cur, s);
    for (const th of s.waiters) this.#wake(th);
    s.waiters = [];
  }

  /**
   * scoped_lock lk(a, b)・std::lock(a, b)（段階 2）：デッドロックを避けて、まとめて lock する。
   * すべて空いていれば一度に取り、空いていないものがあれば、何も持たずに、それが空くまで待ってからやり直す。
   * libstdc++ は「1 つを待って取り、残りは try_lock、だめなら手放して取れなかったものから」だが、この mutex は手放すと待っている
   * スレッドへすぐ渡すので、その手順を写すと、3 つ以上のスレッドが互いに渡し合って終わらないことがある（本物の glibc の mutex は渡さない）。
   * 外から見える結果（デッドロックしない・どの mutex も 1 つのスレッドだけが持つ）は同じ
   */
  *lockAll(ms, loc) {
    const me = this.cur;
    if (new Set(ms).size !== ms.length) {
      const m = ms.find((x, i) => ms.indexOf(x) !== i);
      throw new CRuntimeError('other', `同じ mutex ${m.name} を、まとめて lock する所に 2 回渡しました（std::mutex は同じスレッドが 2 回 lock できません。未定義動作で、本物では止まったまま返らないことがあります）`, loc,
        `std::mutex '${m.name}' locked twice by the same thread (resource deadlock would occur)`);
    }
    for (;;) {
      for (const m of ms) if (m.owner === me) this.tryLock(m, loc);   // 自分で持っている mutex：未定義動作として止める
      const busy = ms.find(m => m.owner !== null);
      if (!busy) {
        for (const m of ms) {
          m.owner = me;
          this.race.acquire(me, m);
        }
        return;
      }
      (busy.freeWaiters ??= []).push(me);
      yield* this.#block(`lock ${busy.name} (held by ${busy.owner.name})`, loc, () => { busy.freeWaiters = busy.freeWaiters.filter(x => x !== me); });
    }
  }

  /** atomic の操作：同期として扱う（置いて、受け取る） */
  atomic(o) {
    this.race.acquire(this.cur, o);
    this.race.release(this.cur, o);
  }

  /** 読み書き（データ競合の候補） */
  access(holder, key, write, loc, name) {
    if (this.race.on) this.race.access(this.cur, holder, key, write, loc, name);
  }
}
