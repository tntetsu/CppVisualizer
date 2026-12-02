/**
 * write-tracking.js — 書き込みを数えて、外側のフレームの写しを作らずに済ませる（記録の時間を再帰の深さの 2 乗にしない。台帳 XR-019）
 *
 * GoVisualizer の src/engine/write-tracking.js（コミット 5b14985）を写した。仕組みと、共通コアへ移す手順は
 * GoVisualizer の docs/write-tracking-core-plan.md。共通コアへ移すまで、各言語が派生クラスとして持つ（ADR-017）。
 *
 * 共通コアの Recorder は、イベントごとに見えている全フレームの変数を写して、前のイベントと比べる（JSInterpreter の ADR-018）。
 * 写して比べる時間は深さに比例するので、深い再帰では全体が深さの 2 乗になる（sum(1000) で 5 秒）。
 *
 * 外側のフレーム（一番内側でないフレーム）の変数の写しが変わるのは、次のときだけ：
 * - そのフレームのスコープの変数に書き込んだ（スコープの bindings への set・delete。TrackedMap が数える）
 * - 配列・構造体・std::string・vector・map などの中身を書き換えた（ポインタ・参照で、外側のフレームからも見える。
 *   評価器が noteHeapWrite() で知らせる）
 * - フレームを積んだ・降ろした（呼び出した地点の環境が変わる。pushFrame・popFrame が数える）
 * 前のイベントからこれがなければ、外側のフレームの写しとコールスタックは前のイベントのものをそのまま使い、
 * 一番内側のフレームと、今の環境（env）・グローバルのブロックだけを写す。
 *
 * C で足したこと：関数の中の static の変数のスコープは、同じ関数の再帰のすべての段から見える。そのスコープへの書き込みは、
 * 中身の書き換えと同じに数える（TrackedMap の shared）。static のスコープの親のつなぎ直し（ブロックに入る・出る）も同じ。
 *
 * **評価器の約束**：見えている物の中身を書き換えたら、必ず noteHeapWrite() を呼ぶ（C ではほとんどの書き込みが memory.js の
 * locate の set と assignAggregate を通るので、そこで呼ぶ。それ以外の書き換えは interpreter.js・builtins.js の各所で呼ぶ）。
 * 外側のフレーム（Frame の物）は、一番内側でなくなった後は書き換えない。知らせ忘れると、外側のフレームが古い値のまま表示される。
 * 守れているかは、追跡あり・なしのトレースを比べるテストで確かめる（tests/write-tracking.test.js）。
 */
import { Recorder, shareCallStack } from 'js-interpreter/core';

let heapWrites = 0;
/** 書き込み（中身の書き換えと、参照が指しうる変数への代入）の通し番号。写しの使い回し（CachingSeen）が、記録してから書き込みがないかを見る */
let writeEpoch = 0;
/** 前のイベントから書き込んだスコープ（多すぎたら諦めて全部を写す） */
const dirty = new Set();
let dirtyOverflow = false;
const DIRTY_MAX = 64;

/** 一度でも写した物（元の物）。一度も写していない物の中身の書き換えは、どの写しにも影響しない */
const recorded = new WeakSet();

/**
 * 配列・構造体・map などの中身を書き換えた（評価器が呼ぶ）。
 * block：書き換えた所を含む、確保した箱の一番上（ポインタ・参照はいつも箱の一番上を指すので、中の物だけが写されていることはない）。
 * その箱を一度も写していなければ数えない（作ったばかりの箱に値を入れる所。連結リストを作るループなど）
 */
export function noteHeapWrite(block = null) {
  if (block !== null && !recorded.has(block)) return;
  heapWrites++;
  writeEpoch++;
}

function markDirty(scope) {
  if (dirty.size < DIRTY_MAX) dirty.add(scope);
  else dirtyOverflow = true;
}

/**
 * スコープの変数の表。書き込んだら、どのスコープかを覚える。
 * shared：いくつものフレームから見えるスコープ（C の関数の中の static の変数）。書き込みを中身の書き換えと同じに数える
 */
export class TrackedMap extends Map {
  // owner・shared は private にする（スコープは値の写しから参照のまま指されるので、画面が値を JSON にするときに循環にならないように）
  #owner;
  #shared;
  constructor(owner, shared = false) { super(); this.#owner = owner; this.#shared = shared; }
  // 通し番号（writeEpoch）を進めるのは、参照（CRef）が指しうる変数（スコープの refs に場所がある変数）への書き込みだけ。
  // 参照の写しは参照先の今の値を持つが、ポインタの写しは場所だけを持つので、ほかの変数への代入では物の写しは変わらない
  #mark(k) {
    if (k === undefined || this.#owner?.refs?.has(k)) writeEpoch++;
    if (this.#shared) heapWrites++;
    else if (this.#owner) markDirty(this.#owner);
  }
  set(k, v) { this.#mark(k); return super.set(k, v); }
  delete(k) { this.#mark(k); return super.delete(k); }
  clear() { this.#mark(); super.clear(); }
}

/**
 * 写すときの対応表（元の物 → 写し）。正の写し（SnapshotSharer の canon）を記録してから書き込みが一度もない物は、
 * 写し直さずに正の写しを返す（大きな物を、イベントごとにたどらない。C で追加。台帳 XR-019 の「大きな物」）。
 * 書き込みには、参照が指しうる変数（スコープの refs に場所がある変数）への代入も含める：参照（CRef）の写しは、参照先の変数の今の値を持つ。
 * 正の写しで済ませた物は、表の中身（for … of）には入らない（SnapshotSharer.share は新しく作った写しだけを見る）
 */
class CachingSeen extends Map {
  constructor(canon, stamps) { super(); this.canon = canon; this.stamps = stamps; }
  #cached(k) { return this.stamps.get(k) === writeEpoch ? this.canon.get(k) : undefined; }
  has(k) { return super.has(k) || this.#cached(k) !== undefined; }
  get(k) { return super.has(k) ? super.get(k) : this.#cached(k); }
}

/**
 * 書き込みを数えて、外側のフレームの写しを前のイベントと共有する Recorder。
 * options.trackWrites === false なら、共通コアの Recorder と同じ（追跡なし。比べるテストに使う）。
 * options.trackWrites を渡さないときは TrackingRecorder.trackWrites（既定は true。比べるテストが false にする）
 */
export class TrackingRecorder extends Recorder {
  static trackWrites = true;

  #track;
  /** 前のイベントの後に、積んだ・降ろしたフレームの一番下の位置（これより下のフレームは変わっていない） */
  #minTouched = Infinity;
  #heapAt = -1;
  /** 深さ（フレームの数）ごとに、最後に使ったフレームの写しの配列とコールスタックの配列（降ろした後に使い回す） */
  #byDepth = [];
  /** 元の物 → 正の写しを記録したときの書き込みの通し番号（CachingSeen） */
  #stamps = new WeakMap();

  constructor(maxSteps = 0, options = {}) {
    super(maxSteps, options);
    this.#track = (options.trackWrites ?? TrackingRecorder.trackWrites) && this.sharer !== null;
  }

  pushFrame(frame, callEnv) {
    // 今の一番内側は、呼び出した地点の環境で写し直す
    this.#minTouched = Math.min(this.#minTouched, this.frameEnvStack.length - 1);
    super.pushFrame(frame, callEnv);
  }

  popFrame() {
    super.popFrame();
    this.#minTouched = Math.min(this.#minTouched, this.frameEnvStack.length - 1);
  }

  snapshotEvent(env, withValue, rawValue) {
    const prev = this.trace[this.trace.length - 1];
    const n = this.frameEnvStack.length;
    // 外側のフレームのうち、前のイベントのものをそのまま使えるもの（位置 0〜keep-1）
    let keep = 0;
    if (this.#track && prev && heapWrites === this.#heapAt && !dirtyOverflow && n > 1) {
      const inner = this.#innermostChain(env, n);
      if ([...dirty].every(s => inner.has(s) || !s.parent)) keep = Math.max(0, Math.min(this.#minTouched, n - 1, prev.frameEnvs.length - 1));
    }
    this.#heapAt = heapWrites;
    this.#minTouched = Infinity;
    dirty.clear();
    dirtyOverflow = false;
    if (!this.#track) return super.snapshotEvent(env, withValue, rawValue);
    const seen = new CachingSeen(this.sharer.canon, this.#stamps);
    if (keep === 0) {
      // 共通コアの Recorder.snapshotEvent と同じ手順（対応表だけ CachingSeen にする）
      const vars = this.snapshotVars(env, seen);
      const value = withValue ? this.clone(rawValue, seen) : undefined;
      const r = { callStack: shareCallStack(this.callStack, prev?.callStack), ...this.sharer.share(seen, vars, prev, value) };
      this.#stamp(seen);
      return this.#reuseByDepth(r, prev);
    }

    // 一番内側（と、積んだ・降ろした所から上）だけを写す
    const fresh = {
      env: env.snapshot(seen, this.clone),
      frameEnvs: [],
      globalBlockVars: this.callSiteEnvs[0]?.snapshotBlocks(seen, this.clone) ?? {},
    };
    for (let i = keep; i < n; i++) fresh.frameEnvs.push(this.frameEnvStack[i].snapshotFrom(this.callSiteEnvs[i + 1] ?? env, seen, this.clone));
    const value = withValue ? this.clone(rawValue, seen) : undefined;
    const tailPrev = { env: prev.env, frameEnvs: prev.frameEnvs.slice(keep), globalBlockVars: prev.globalBlockVars };
    const shared = this.sharer.share(seen, fresh, tailPrev, value);
    this.#stamp(seen);
    const sameTail = shared.frameEnvs === tailPrev.frameEnvs && prev.frameEnvs.length === n;
    return this.#reuseByDepth({
      callStack: this.#callStack(prev.callStack, keep),
      env: shared.env,
      frameEnvs: sameTail ? prev.frameEnvs : prev.frameEnvs.slice(0, keep).concat(shared.frameEnvs),
      globalBlockVars: shared.globalBlockVars,
      value: shared.value,
    }, prev);
  }

  /** 新しく写した物の正の写しは、今の書き込みの通し番号の時点のもの */
  #stamp(seen) {
    for (const live of seen.keys()) { this.#stamps.set(live, writeEpoch); recorded.add(live); }
  }

  /**
   * フレームを降ろした後の配列は、積む前と同じ中身になることが多い。深さごとに最後に使った配列を覚えておき、
   * 要素がすべて同じ物なら使い回す（新しい配列を作ったときだけ比べる）
   */
  #reuseByDepth(r, prev) {
    if (!this.#track) return r;
    const n = r.frameEnvs.length;
    const c = this.#byDepth[n];
    const sameArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    if (c) {
      if (r.frameEnvs !== prev?.frameEnvs && r.frameEnvs !== c.frameEnvs && sameArr(r.frameEnvs, c.frameEnvs)) r.frameEnvs = c.frameEnvs;
      if (r.callStack !== prev?.callStack && r.callStack !== c.callStack && sameArr(r.callStack, c.callStack)) r.callStack = c.callStack;
    }
    this.#byDepth[n] = { frameEnvs: r.frameEnvs, callStack: r.callStack };
    return r;
  }

  /** 今の環境から、一番内側のフレームの呼び出しの環境までのスコープ */
  #innermostChain(env, n) {
    const top = this.frameEnvStack[n - 1];
    const set = new Set();
    for (let e = env; e; e = e.parent) { set.add(e); if (e === top) break; }
    return set;
  }

  /** コールスタックの写し：位置 keep より下は前のイベントのものを使う */
  #callStack(prev, keep) {
    const n = this.callStack.length;
    const same = (f, p) => {
      const ka = Object.keys(f), kb = Object.keys(p);
      return ka.length === kb.length && ka.every((k, j) => k === kb[j] && Object.is(f[k], p[k]));
    };
    const tail = [];
    let changed = prev.length !== n;
    for (let i = keep; i < n; i++) {
      const p = prev[i];
      if (p && same(this.callStack[i], p)) tail.push(p);
      else { tail.push({ ...this.callStack[i] }); changed = true; }
    }
    return changed ? prev.slice(0, keep).concat(tail) : prev;
  }
}
