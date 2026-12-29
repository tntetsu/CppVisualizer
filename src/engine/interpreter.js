/**
 * interpreter.js — C の評価器
 *
 * 共通コア（js-interpreter/core）の Recorder で、各ノードの評価を enter/exit のイベントとして記録する
 * （オムニシェント・デバッグ）。式の型は静的な検査（check.js）が付けた node.ctype を使う。
 * 値の持ち方とメモリのモデルは memory.js（ADR-002）。
 */
import { Recorder, Scope, createCloner, ReturnSignal, BreakSignal, ContinueSignal, drive } from 'js-interpreter/core';
import { CRuntimeError, CCompileError, ExitSignal } from './errors.js';
import {
  T, VA_SLOT, smartType, isSmart, isOwningSmart, ptr, ref, array, isArray, isStruct, isPointer, isInteger, isFloating, isFunc, isVoid, isWide, isCharType, typeName, promote, isRef, isStringType, isVector, isMap, isExc, excDerives, EXCEPTIONS, isBaseOf, isStream, userCopyCtor, needsCopyCall, sameType, gccTypeName,
  isPair, userOrdered, isIter, isRandomIter, isAtomic, atomicType, isSyncType, isThreadType, isMutexType, isLockType, isDuration,
} from './types.js';
import { elemPtr as elemPtrOf, dqLo, dqShift, dqInvalidate, makeIter, iterMove, iterDistance, iterIndex, compareIters, derefIter, checkIter, vecChange, vecReserve, vecCapacity, isNodeIter, nodePlace, nodeStep, nodeEqual, makeNodeIter, nodeIndex, ensureIds, spliceIds, cloneIds } from './iterators.js';
import { htRehashes, htInsertIndex, htRehash, htBucketCount, htPrepareAssign } from './hashtable.js';
import { newTree, attachTree, attachComparator, leftmost, rightmost, prev, next, inorder, insertAndRebalance, eraseAndRebalance } from './rbtree.js';
import {
  UNINIT, CChar, Allocator, makeStorage, zeroOf, copyAggregate, assignAggregate, makePtr, varRef, locate, isPtr, isContainer,
  ptrAddr, INT_BLOCK, isIntPtr, decodeBytes, isVarRef, CppString, isCppString, readCString, isCppMap, copyMap, copyValue, scalarRange, makeMutex,
  makeCondVar, newSharedState, makeFutureLike, refreshState, detachState,
  movePtr, noteRegion, refreshRegion,
} from './memory.js';
import { BUILTINS, BUILTIN_SIGS, createRand, InputBuffer } from './builtins.js';
import { decay, ownsSmart, ownsDtor, classDtor } from './check.js';
import { createStreams, isStreamValue, streamBytes, streamRead, streamBytesF, makeStringStream, isStringStreamValue, setStreamText, writeStringStream, readerOf, makeManip, applyManip } from './iostream.js';
import { stdSort, makeHeap, pushHeap, popHeap } from './stdsort.js';
import { FlowTrackingRecorder, TrackedMap, noteHeapWrite } from './write-tracking.js';
import { Threads } from './threads.js';
import { pointerText } from './show.js';

// 呼び出しの深さの上限（main を 1 段と数える）。評価器は JS のスタックを使わないので（ADR-016）、上限は記録の時間とメモリで決める。
// 記録の時間は書き込みの追跡で深さに比例するようにした（ADR-017）。メモリはまだ深さの 2 乗（イベントごとにフレームの数の長さの配列）。
// 画面の呼び出しツリーが深さだけ再帰していた間は 1,000 段にしていた（台帳 XR-021）。画面が直ったので、各言語とそろえて 3,000 段
// （台帳 XR-030。tests/ui-deep-recursion.test.js が上限の深さで画面を確かめる）
export const MAX_CALL_DEPTH = 3000;

/**
 * 箱の情報（__c）の写し。使えなくなったイテレーター・ポインタを、その時点の図でも見分けられるように、出来事の並び（写しどうしで
 * 共有する）のその時点の数を持たせる（ADR-050）
 */
function cloneMeta(val) {
  const c = { ...val.__c };
  if (c.hist) c.histCount = c.hist.length;
  if (c.regions) c.regionCount = c.regions.length;
  const re = htRehashes(val);
  if (re) c.rehashCount = re;
  return c;
}

/** スナップショット用のクローン：配列の箱の情報（__c）を保つ */
function cCloneHook(val, clone, seen) {
  // std::string（ADR-009 の追記 5a）：その時点の中身。同じ string を指す値（set<string> のイテレーターの要素。ADR-038）は同じ写しに
  if (isCppString(val)) { const c = val.copy(); seen.set(val, c); return c; }
  // multiset の要素を見分ける印（ADR-042）：同じ印は同じ写しに（イテレーターの item と、並びの印の写しが同じ物になるように）
  if (val?.__type__ === 'CNodeId') { const c = { __type__: 'CNodeId' }; seen.set(val, c); return c; }
  if (isCppMap(val)) {   // std::map：要素（pair）を写す。同じ map を指す値は同じ写しに
    const c = { __type__: 'CppMap', __c: cloneMeta(val), items: [] };
    seen.set(val, c);
    c.items = val.items.map(p => clone(p));
    return c;
  }
  // 参照（ADR-009 の追記 5a）：その時点の参照先の値を持たせる（ビューは参照先の値を見せる）
  if (val?.__type__ === 'CRef') {
    let v;
    try { v = locate(val.ptr, val.to, null).get(); } catch { v = UNINIT; }
    // 場所も同じ対応表で写す（メモリのビューの矢印が、記録の中の箱を指すように）
    return { __type__: 'CRef', ptr: clone(val.ptr), to: val.to, value: clone(v) };
  }
  if (Array.isArray(val) && val.__c) {
    const c = [];
    seen.set(val, c);
    for (const x of val) c.push(clone(x));
    c.__c = cloneMeta(val);
    cloneIds(val, c, clone);   // multiset のイテレーターが要素を見分ける印（ADR-042）
    return c;
  }
  return undefined;
}
export const cloneValue = createCloner(cCloneHook);

/**
 * swap(v, w) の前に呼び、入れ替えたあとに返した関数を呼ぶ（ADR-038）。本物では、前に取ったイテレーターは相手のコンテナの要素へ
 * 移って使えるままだが、エンジンは中身を写して入れ替えるので、それをまねない。vector は入れ替えの出来事（代入）を swap の印 1 つに、
 * map・set は swap の数を増やし、前に取ったイテレーターを使うと「まだ対応していません」と言う
 */
function swapMark(v) {
  const c = v?.__c;
  if (!c || !(Array.isArray(v) || isCppMap(v))) return () => {};
  const n = c.hist?.length ?? 0, r = c.regions?.length ?? 0;
  return () => {
    const hist = c.hist ?? (c.hist = []);
    hist.length = Math.min(hist.length, n);
    hist.push({ swap: true });
    if (c.regions) c.regions.length = r;
    noteRegion(c, { swap: true });   // 要素を指すポインタ・参照も同じ（ADR-050）
    c.swaps = (c.swaps ?? 0) + 1;
  };
}

/**
 * C の記録：共通コアの Recorder に、式の値を画面に見せるための印を足す（ADR-006）。
 * - 配列が先頭の要素へのポインタに変わる所（関数の引数・代入・演算。静的な検査が node.showDecayed を付ける）は、
 *   値を配列でなく、先頭の要素へのポインタとして記録する（&arr[0]）
 * - 後置の演算子（[ ]・->・後置の ++/--）の左のポインタ（node.postfixOperand）は、paren の印を付ける。
 *   言語プロファイルが (&arr[0]) と書き、式評価のビューの (&arr[0])[1] が C として正しく読める
 */
class CRecorder extends FlowTrackingRecorder {
  /** 0 でなければ記録しない（コンパイラが作るコードの中・static の変数の初期化。enter は null を返し、exit は何もしない） */
  muted = 0;
  #races = null;

  /** データ競合（ADR-048 ★2）：止める前のイベントに、競合した 2 つの読み書きを持たせる（画面の印。Java の noteRace と同じ形） */
  noteRace(r) { (this.#races ??= []).push(Object.freeze(r)); }

  eventExtras() {
    const extras = super.eventExtras();
    if (!extras.flows) return extras;
    const races = this.#races;
    this.#races = null;
    return races ? { ...extras, races } : extras;
  }

  enter(node, env, depth, callDepth) {
    if (this.muted || node.noRecord) return null;   // noRecord：コンパイラが作る式（範囲 for の __begin != __end など。ADR-039）
    return super.enter(node, env, depth, callDepth);
  }

  exit(tok, rawValue) {
    if (!tok) return;
    super.exit(tok, rawValue);
    const node = tok.node;
    if (!node.showDecayed && !node.postfixOperand) return;
    const exit = this.trace[this.trace.length - 1];
    let v = exit.value;
    if (node.showDecayed && Array.isArray(v) && v.__c) v = makePtr(v, 0, node.ctype.of);
    if (node.postfixOperand && isPtr(v)) v = { ...v, paren: true };
    exit.value = v;
  }
}

export function createRecorder(maxSteps = 0) {
  // flowStacks：止まっているスレッドのフレームの変数も写す（ADR-048。スレッドを使わないプログラムでは何もしない）
  return new CRecorder(maxSteps, { clone: cloneValue, flowStacks: true });
}

/** C のスコープ。types：変数の型、refs：&x の箱、blocks：このスコープの配列・構造体の箱、frame：関数のフレーム */
export class CScope extends Scope {
  constructor(parent = null, kind = 'block') {
    super(parent, kind);
    // 変数の表：書き込みを数える（write-tracking.js。台帳 XR-019）。関数の中の static の変数のスコープは、再帰のすべての段から見えるので、
    // 書き込みを中身の書き換えと同じに数える
    this.bindings = new TrackedMap(this, kind === 'static');
    this.types = new Map();
    this.refs = new Map();
    this.blocks = [];
    this.dtors = [];   // C++：このスコープが終わるときにデストラクタを呼ぶオブジェクト（作った順。ADR-009 の追記 5b）
    this.dead = false;
    this.frame = parent?.frame ?? null;
    this.fn = parent?.fn ?? null;
  }
}

/** スコープを抜けた：中の変数はなくなる（指していたポインタは使えなくなる） */
function killScope(scope) {
  if (scope.blocks.length) noteHeapWrite();   // 中の箱を「なくなった」にする（外のフレームのポインタが指していれば、見え方が変わる）
  scope.dead = true;
  for (const b of scope.blocks) b.__c.dead = true;
}

export function createRuntime(recorder, ast, { stdin = '' } = {}) {
  const decoder = new TextDecoder('utf-8');
  const rt = {
    recorder, ast,
    global: new CScope(null, 'global'),
    functions: new Map(),
    fnValues: new Map(),
    fnPointers: new Map(),   // 関数へのポインタの値（Phase 6a）
    alloc: new Allocator(),
    rand: createRand(),
    input: new InputBuffer(stdin),
    streams: createStreams(),
    callCount: 0,
    globalTypes: {},
    strings: new Map(),
    stdout: [],
    exitCode: 0,
    write(bytes) {
      rt.stdout.push(...bytes);
      const text = decoder.decode(Uint8Array.from(bytes), { stream: true });
      if (text) recorder.write(text);
    },
    // cerr：コンソールには出すが、標準出力（本物と比べる出力）には入れない
    writeErr(bytes) {
      const text = new TextDecoder('utf-8').decode(Uint8Array.from(bytes));
      if (text) recorder.write(text);
    },
  };
  // スレッド（ADR-048）：データ競合は未定義動作として止める（★2 案 a）
  rt.threads = new Threads(rt, { race: (r) => { throw raceError(r, rt.threads); } });
  raceWatch = null;
  return rt;
}

// ── スレッド（ADR-048 段階 1。スケジューラーは threads.js） ─────────────────────

/** データ競合を見張るスケジューラー（2 つ目のスレッドを作ってから。読み書きの所が見る） */
let raceWatch = null;

/** 場所 p（locate の結果 lv）の読み書きを、データ競合の見張りに知らせる。同期の物（atomic・mutex など）は数えない */
function noteAccess(p, lv, type, write, loc) {
  if (isSyncType(type) || !p || p === UNINIT) return;
  const b = p.base;
  if (isVarRef(b)) raceWatch.access(b.scope, b.name, write, loc, b.name);
  else raceWatch.access(b, lv.where, write, loc, lv.where);
}

/** データ競合の誤り（TSan が知らせる所で止める。本物の TSan の 1 行目に寄せる） */
function raceError(r, threads) {
  const nameOf = (id) => threads.list.find(x => x.id === id)?.name ?? '?';
  const what = (w) => (w ? '書き込み' : '読み出し');
  const en = (w) => (w ? 'write' : 'read');
  return new CRuntimeError('data-race',
    `データ競合：${nameOf(r.flow)} の${what(r.write)}と、${nameOf(r.prev.flow)} の ${r.prev.line} 行目の${what(r.prev.write)}が、${r.name} を同期なしで使いました。`
    + `どちらが先かが決まらず、結果が決まらない未定義動作です（mutex で守るか、atomic を使います）`, r.loc,
    `ThreadSanitizer: data race on '${r.name}' (${en(r.write)} by ${nameOf(r.flow)}, previous ${en(r.prev.write)} by ${nameOf(r.prev.flow)} at line ${r.prev.line})`);
}

/** スレッドの値：{ __type__: 'CThread', state }（state は見せる文字列）。動いているスレッドの情報は th（列挙しない。写さない） */
function threadValue(th, state) {
  const v = { __type__: 'CThread', state };
  Object.defineProperty(v, 'th', { value: th, writable: true, enumerable: false });
  return v;
}

/** 式の名前（m・c.m・p->m・ms[…]。mutex の説明に使う） */
function exprLabel(n) {
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'MemberExpression') return n.computed ? `${exprLabel(n.object)}[…]` : `${exprLabel(n.object)}${n.arrow ? '->' : '.'}${n.property.name}`;
  if (n.type === 'UnaryExpression' && n.operator === '*') return `*${exprLabel(n.argument)}`;
  return '…';
}

/** mutex の値の、スケジューラーの情報（名前がなければ、使った式の名前を付ける。クラスのフィールドの mutex） */
function mutexOf(mv, node) {
  if (!mv.m.name) mv.m.name = exprLabel(node);
  return mv.m;
}

/** mutex の見え方を、スケジューラーの情報に合わせる（持ち主が変わった） */
function syncMutexView(m) {
  const owner = m.owner?.name ?? null;
  if (m.view.owner !== owner) { m.view.owner = owner; noteHeapWrite(); }
}

/** atomic の場所ごとの同期の印（データ競合の見張りが「先に起きた」をたどる） */
const atomicSyncs = new WeakMap();
function atomicSync(p) {
  return isVarRef(p.base) ? atomicSyncOf(p.base.scope, p.base.name) : atomicSyncOf(p.base, p.offset);
}
function atomicSyncOf(holder, key) {
  let m = atomicSyncs.get(holder);
  if (!m) atomicSyncs.set(holder, m = new Map());
  if (!m.has(key)) m.set(key, {});
  return m.get(key);
}

/** atomic の場所 p の値を読む・書く（ひとまとまり。同期として扱う） */
function atomicLoad(p, t, loc, rt) {
  const v = load(p, t, loc);
  rt.threads.atomic(atomicSync(p));
  return v;
}
function atomicStore(p, t, v, loc, rt) {
  store(p, t, v, loc);
  rt.threads.atomic(atomicSync(p));
}
/** atomic の整数の計算：桁あふれは本物と同じく折り返す（未定義動作にならない） */
function atomicArith(op, a, b, t, loc) {
  const pt = promote(t.of);
  const x = convert(a, t.of, pt), y = convert(b, t.of, pt);
  const big = (v) => BigInt(v);
  const r = { '+': (u, w) => u + w, '-': (u, w) => u - w, '&': (u, w) => u & w, '|': (u, w) => u | w, '^': (u, w) => u ^ w }[op](big(x), big(y));
  return wrapInt(pt.size === 8 ? r : Number(BigInt.asIntN(64, r)), t.of);
}

/** terminate の誤り（join も detach もしない std::thread が壊れた。本物は終わりのコード 134） */
function terminateError(name, th, loc, assign = false) {
  return new CRuntimeError('terminate',
    `${th.name} を join も detach もしないまま、変数 ${name} ${assign ? 'に別のスレッドを代入しました' : 'の寿命が終わりました'}。本物のプログラムはここで止まります（std::terminate）。`
    + `寿命が終わる前に ${name}.join() で終わりを待つか、${name}.detach() で切り離します`, loc, 'terminate called without an active exception');
}

/**
 * join・detach できないスレッド（作っていない・join 済み・detach 済み）：本物と同じく std::system_error を投げる
 * （★10 案 a：catch で捕まえられる。捕まえなければ terminate。hint は捕まえなかったときの説明に添える）
 */
function notJoinableError(name, op, v, loc) {
  const why = v.state === 'joined' ? 'もう join した' : v.state === 'detached' ? ' detach した' : v.state === 'no thread' ? '動かす関数を渡さずに作った（か、ほかへ移した）' : '動かす関数を渡さずに作った';
  return libThrow('system_error', 'Invalid argument', loc, `${name}.${op}() はできません（${name} は${why}スレッドです。join・detach できるのは、動いているスレッドに 1 回だけです）`);
}

/** future・promise の誤り（std::future_error。★10 案 a）：what() は libstdc++ と同じ */
function futureError(what, loc, hint) {
  return libThrow('future_error', `std::future_error: ${what}`, loc, hint);
}

/** condition_variable の値の、スケジューラーの情報（名前がなければ使った式の名前。待つスレッドが変わったら見せる文字列を直す） */
function cvOf(v, node) {
  const cv = v.cv;
  if (!cv.name) cv.name = exprLabel(node);
  cv.onChange ??= () => {
    const t = cv.waiters.length ? `waiting: ${cv.waiters.map(x => x.name).join(', ')}` : 'no waiters';
    if (cv.view.text !== t) { cv.view.text = t; noteHeapWrite(); }
  };
  return cv;
}

/** future の寿命の終わり（段階 2）：async のタスクを持つ最後の future なら、本物と同じくタスクの終わりを待つ */
function* releaseFuture(v, rt, loc) {
  const s = v?.s;
  if (!s) return;
  if (s.task && s.views.size === 1) yield* rt.threads.join(s.task, loc);
  detachState(v);
}

/** promise の寿命の終わり（段階 2）：値を入れないまま壊れ、future が待っていれば、future_error（Broken promise）を入れる */
function releasePromise(v, rt) {
  const s = v?.s;
  if (!s) return;
  detachState(v);
  if (!s.done && [...s.views].some(x => x.kind === 'future')) {
    s.exc = { value: makeExc('future_error', 'std::future_error: Broken promise'), type: EXCEPTIONS.future_error };
    rt.threads.futureSet(s);
    refreshState(s);
  }
}

/**
 * std::thread を作る：呼ぶ関数と引数を、作ったスレッドで求めて写し（参照の引数は std::ref の先）、新しいスレッドで呼ぶ。
 * info は静的な検査が置いた { fn, args }。label は見出しに添える変数の名前
 */
function* spawnThread(info, node, env, rt, d, cd, label) {
  const { target, vals } = yield prepareTask(info, env, rt, d, cd);
  const th = rt.threads.spawn(function* body() {
    if (target.closure) return (yield callClosure(target.closure, vals, rt, 0, 0, node.loc));
    return (yield callFunction(target.fn, vals, rt, 0, 0, node.loc));
  }, node.loc, label);
  if (rt.threads.race.on) raceWatch = rt.threads;
  return threadValue(th, th.name.replace(/ \(.*\)$/, ''));
}

/**
 * std::async(f, 1)（段階 2）：関数と引数は std::thread と同じく、呼んだスレッドで求めて写す。★9 案 a：launch::deferred でなければ
 * 新しいスレッドで動かす（見出しの名前は、受け取った変数で付け直す）。結果・例外は共有の状態に入れ、get で受け取る
 */
function* asyncCall(node, env, rt, d, cd) {
  const info = node.asyncCall;
  const { target, vals } = yield prepareTask(info, env, rt, d, cd);
  const s = newSharedState();
  const run = function* (depth, callDepth) {
    try {
      s.value = target.closure ? (yield callClosure(target.closure, vals, rt, depth, callDepth, node.loc)) : (yield callFunction(target.fn, vals, rt, depth, callDepth, node.loc));
    } catch (e) {
      if (!(e instanceof CppThrow)) throw e;   // 未定義動作などは、プログラム全体を止める
      s.exc = { value: e.value, type: e.type };   // タスクの中の例外は、get で投げ直す
    }
    rt.threads.futureSet(s);
    refreshState(s);
  };
  if (info.policy === 'deferred') s.deferred = run;
  else {
    s.task = rt.threads.spawn(function* body() { yield run(0, 0); }, node.loc, null);
    if (rt.threads.race.on) raceWatch = rt.threads;
  }
  return makeFutureLike('future', s);
}

// ── C の pthread（ADR-048 段階 3。スケジューラーは段階 1・2 と同じ） ───────────────────

/** pthread_exit：スレッドの関数から抜ける合図（スレッドの本体が受け取って、戻り値にする） */
class PthreadExit {
  constructor(value) { this.value = value; }
}

/** pthread の関数（BUILTIN_SIGS の pthread.h）と sleep・usleep */
export const PTHREAD_FUNCS = new Set(['pthread_create', 'pthread_join', 'pthread_detach', 'pthread_exit', 'pthread_mutex_init', 'pthread_mutex_destroy',
  'pthread_mutex_lock', 'pthread_mutex_unlock', 'pthread_mutex_trylock', 'pthread_cond_init', 'pthread_cond_destroy', 'pthread_cond_wait',
  'pthread_cond_signal', 'pthread_cond_broadcast', 'sleep', 'usleep']);

/** 本物がエラーの番号を返して続くが、POSIX では未定義動作の誤り（★14 案 a：止めて説明する） */
function pthreadUB(ja, loc, en) {
  return new CRuntimeError('other', `${ja}（POSIX では未定義動作です。本物はエラーの番号を返して、そのまま続くことがあります）`, loc, en);
}

/** C の mutex の値（初期化していない・破棄したものは、未定義動作として止める） */
function cMutex(p, a, loc, op) {
  const mv = locate(p, T.pthreadMutex, loc).get();
  const m = mutexOf(mv, a.type === 'UnaryExpression' && a.operator === '&' ? a.argument : { type: 'UnaryExpression', operator: '*', argument: a });
  if (op !== 'init' && m.uninit) throw new CRuntimeError('other', `初期化していない mutex ${m.name} を ${op} しました（関数の中の pthread_mutex_t は、PTHREAD_MUTEX_INITIALIZER で初期化するか、pthread_mutex_init を呼んでから使います。未定義動作です）`, loc, `use of uninitialized pthread mutex '${m.name}'`);
  if (op !== 'init' && m.destroyed) throw pthreadUB(`pthread_mutex_destroy で破棄した mutex ${m.name} を ${op} しました`, loc, `use of destroyed pthread mutex '${m.name}'`);
  return m;
}

/** C の条件変数の値 */
function cCond(p, a, loc, op) {
  const v = locate(p, T.pthreadCond, loc).get();
  const cv = cvOf(v, a.type === 'UnaryExpression' && a.operator === '&' ? a.argument : { type: 'UnaryExpression', operator: '*', argument: a });
  if (op !== 'init' && cv.uninit) throw new CRuntimeError('other', `初期化していない条件変数 ${cv.name} を ${op} しました（関数の中の pthread_cond_t は、PTHREAD_COND_INITIALIZER で初期化するか、pthread_cond_init を呼んでから使います。未定義動作です）`, loc, `use of uninitialized pthread condition variable '${cv.name}'`);
  if (op !== 'init' && cv.destroyed) throw pthreadUB(`pthread_cond_destroy で破棄した条件変数 ${cv.name} を ${op} しました`, loc, `use of destroyed pthread condition variable '${cv.name}'`);
  return cv;
}

/** pthread_t の値が指すスレッド（作っていないものは未定義動作） */
function cThread(v, a, loc, op) {
  if (!v.th) throw pthreadUB(`${exprLabel(a)} はまだ pthread_create で作っていないスレッドです。${op} できません`, loc, `${op} of an invalid thread ID`);
  return v.th;
}

/** pthread の関数と sleep・usleep（評価した引数 args で） */
function* pthreadCall(name, args, node, rt) {
  const loc = node.loc;
  const a = node.arguments;
  const threads = rt.threads;
  switch (name) {
    case 'pthread_create': {
      const [tp, attr, fv, arg] = args;
      if (attr !== null) throw new CCompileError('pthread_create の 2 つ目の引数（属性）は、まだ NULL だけが使えます', loc, 'pthread_create with thread attributes is not supported yet');
      const fn = rt.functions.get(fnTarget(fv, loc).key);
      if (!fn) throw new CCompileError(`関数 ${fv.name} は宣言だけで、定義（本体）がありません`, loc, `undefined reference to \`${fv.name}'`);
      const place = isPtr(tp) ? pointerText(tp) : '';
      // glibc と同じく、スレッドを動かす前に pthread_t へ書く（作ったスレッドがその変数を読んでも、データ競合にならない）
      const v = threadValue(null, `thread ${threads.nextNum}`);
      store(tp, T.pthread, v, loc);
      const th = threads.spawn(function* body(me) {
        try {
          me.retval = yield callFunction(fn, [arg], rt, 0, 0, loc);
        } catch (e) {
          if (!(e instanceof PthreadExit)) throw e;
          me.retval = e.value;
        }
      }, loc, place.startsWith('&') ? place.slice(1) : null);
      if (threads.race.on) raceWatch = threads;
      v.th = th;
      th.view = v;
      return 0;
    }
    case 'pthread_join': case 'pthread_detach': {
      const th = cThread(args[0], a[0], loc, name);
      const who = exprLabel(a[0]);
      if (th === threads.cur) throw pthreadUB(`${th.name} が、自分自身を ${name} しました`, loc, `${name} of the calling thread`);
      if (th.joined) throw pthreadUB(`${who}（${th.name}）は、もう pthread_join で待ち終えたスレッドです。${name} は 1 つのスレッドに 1 回だけです`, loc, `${name} of a thread that has already been joined`);
      if (th.detached) throw pthreadUB(`${who}（${th.name}）は pthread_detach で切り離したスレッドです。${name === 'pthread_join' ? '切り離したスレッドは待てません' : 'もう切り離してあります'}`, loc, `${name} of a detached thread`);
      if (name === 'pthread_detach') {
        threads.detach(th);
        th.view.state = 'detached';
        noteHeapWrite();
        return 0;
      }
      yield* threads.join(th, loc);
      th.joined = true;
      th.view.state = 'joined';
      noteHeapWrite();
      if (args[1] !== null) store(args[1], ptr(T.void), th.retval === undefined ? UNINIT : th.retval, loc);
      return 0;
    }
    case 'pthread_exit':
      if (threads.cur === threads.main) throw new CCompileError('main の中の pthread_exit（ほかのスレッドの終わりを待ってから終わる）は、まだ対応していません（pthread_join で待ってから return します）', loc, 'pthread_exit in main is not supported yet');
      throw new PthreadExit(args[0]);
    case 'pthread_mutex_init': case 'pthread_mutex_destroy': {
      if (name === 'pthread_mutex_init' && args[1] !== null) throw new CCompileError('pthread_mutex_init の 2 つ目の引数（属性）は、まだ NULL だけが使えます', loc, 'pthread_mutex_init with attributes is not supported yet');
      const m = cMutex(args[0], a[0], loc, name === 'pthread_mutex_init' ? 'init' : 'pthread_mutex_destroy');
      if (m.owner) throw pthreadUB(`${m.owner.name} が lock している mutex ${m.name} を ${name} しました（unlock してからにします）`, loc, `${name} of a locked pthread mutex '${m.name}'`);
      m.uninit = false;
      m.destroyed = name === 'pthread_mutex_destroy';
      return 0;
    }
    case 'pthread_mutex_lock': {
      const m = cMutex(args[0], a[0], loc, name);
      yield* threads.lock(m, loc);
      syncMutexView(m);
      return 0;
    }
    case 'pthread_mutex_unlock': {
      const m = cMutex(args[0], a[0], loc, name);
      threads.unlock(m, loc);
      syncMutexView(m);
      return 0;
    }
    case 'pthread_mutex_trylock': {
      const m = cMutex(args[0], a[0], loc, name);
      if (m.owner === threads.cur) return 16;   // 自分で持っていても EBUSY（POSIX が決めている。C++ の try_lock と違う）
      const ok = threads.tryLock(m, loc);
      syncMutexView(m);
      return ok ? 0 : 16;   // EBUSY
    }
    case 'pthread_cond_init': case 'pthread_cond_destroy': {
      if (name === 'pthread_cond_init' && args[1] !== null) throw new CCompileError('pthread_cond_init の 2 つ目の引数（属性）は、まだ NULL だけが使えます', loc, 'pthread_cond_init with attributes is not supported yet');
      const cv = cCond(args[0], a[0], loc, name === 'pthread_cond_init' ? 'init' : 'pthread_cond_destroy');
      if (cv.waiters.length) throw pthreadUB(`${cv.waiters.map(x => x.name).join('・')} が待っている条件変数 ${cv.name} を ${name} しました`, loc, `${name} of a pthread condition variable with waiters`);
      cv.uninit = false;
      cv.destroyed = name === 'pthread_cond_destroy';
      return 0;
    }
    case 'pthread_cond_wait': {
      const cv = cCond(args[0], a[0], loc, name);
      const m = cMutex(args[1], a[1], loc, name);
      if (m.owner !== threads.cur) {
        throw new CRuntimeError('other', `${threads.cur.name} が lock していない mutex ${m.name} で pthread_cond_wait を呼びました（pthread_cond_wait の前に pthread_mutex_lock で lock します。未定義動作です）`, loc,
          `pthread_cond_wait with pthread mutex '${m.name}' not owned by the current thread`);
      }
      yield* threads.cvWait(cv, m, loc, () => syncMutexView(m));
      syncMutexView(m);
      return 0;
    }
    case 'pthread_cond_signal': case 'pthread_cond_broadcast':
      threads.notify(cCond(args[0], a[0], loc, name), name === 'pthread_cond_broadcast');
      return 0;
    case 'sleep': {
      const sec = Number(args[0]);
      yield* threads.sleep(sec * 1000, loc, `sleep ${sec} s`);
      return 0;
    }
    case 'usleep': {
      const us = Number(args[0]);
      yield* threads.sleep(us / 1000, loc, `usleep ${us} us`);
      return 0;
    }
  }
  throw new Error(`pthreadCall：${name}`);
}

/** C の atomic_load(&n)・atomic_fetch_add(&n, 1) など（★13 案 a）：ひとまとまりの読み書き（同期として扱う） */
function* cAtomicCall(node, env, rt, d, cd) {
  const name = node.cAtomic;
  const [pa, va] = node.arguments;
  const p = yield rv(pa, env, rt, d, cd);
  const to = p?.to;
  const at = to && isAtomic(to) ? to : atomicType(to ?? T.int);
  const v = va ? convert((yield rv(va, env, rt, d, cd)), decay(va.ctype), at.of, va.loc) : undefined;
  if (p === null || p === UNINIT) locate(p, at.of, node.loc);   // ヌル・値を入れていないポインタ：同じ説明で止める
  const loc = node.loc;
  const pp = isAtomic(to) ? p : movePtr(p, 0, to);
  // ふつうの int を指すポインタ（gcc の総称の関数と同じく使える）：ひとまとまりの操作なので、ふつうの読み書きとして数えない
  const watch = raceWatch;
  if (!isAtomic(to)) raceWatch = null;
  try {
    return cAtomicOp(name, pp, to, at, v, loc, rt);
  } finally {
    raceWatch = watch;
  }
}

function cAtomicOp(name, pp, to, at, v, loc, rt) {
  switch (name) {
    case 'atomic_load': return atomicLoad(pp, to, loc, rt);
    case 'atomic_store': case 'atomic_init': atomicStore(pp, to, v, loc, rt); return undefined;
    case 'atomic_exchange': { const old = atomicLoad(pp, to, loc, rt); atomicStore(pp, to, v, loc, rt); return old; }
    default: {
      const op = { atomic_fetch_add: '+', atomic_fetch_sub: '-', atomic_fetch_and: '&', atomic_fetch_or: '|', atomic_fetch_xor: '^' }[name];
      const old = atomicLoad(pp, to, loc, rt);
      atomicStore(pp, to, atomicArith(op, old, v, at, loc), loc, rt);
      return old;
    }
  }
}

/** std::thread・std::async の呼ぶ関数と引数を求める（引数は写す。参照の引数は std::ref の先） */
function* prepareTask(info, env, rt, d, cd) {
  const { fn, args, callable: c } = info;
  let target;
  if (fn.kind === 'function') target = { fn: rt.functions.get(fn.key) };
  else {
    const v = yield rv(c, env, rt, d, cd);
    if (fn.kind === 'closure') target = { closure: v };
    else target = { fn: rt.functions.get(fnTarget(v, c.loc).key) };   // 関数へのポインタ（thread t(fp, 5);・thread u(&f, 7);）：指す関数の定義を引く
  }
  const vals = [];
  for (const [i, a] of args.entries()) {
    const p = fn.params[i];
    if (a.threadRef) {   // std::ref(x)：x を指す参照
      const tok = rt.recorder.enter(a, env, d, cd);
      const x = a.arguments[0];
      const xp = yield addrOf(x, env, rt, d, cd);
      const to = isRef(p) ? p.to : decay(x.ctype);
      rt.recorder.exit(tok, locate(xp, to, x.loc).get());
      const r = { __type__: 'CRef', ptr: movePtr(xp, 0, to), to };
      vals.push(isRef(p) ? r : convert(load(r.ptr, to, a.loc), to, p, a.loc));
      continue;
    }
    const want = isRef(p) ? p.to : p;
    const raw = yield rv(a, env, rt, d, cd);
    const cv = raw?.__type__ === 'CSync' ? raw : isContainer(raw) || isCppString(raw) ? copyValue(raw) : convert(raw, decay(a.ctype), want, a.loc);
    if (!isRef(p)) { vals.push(cv); continue; }
    // const T &：スレッドが持つ写しに結び付ける（本物も、引数を写してから渡す）
    const hold = new CScope(null, 'block');
    hold.define('arg', cv);
    hold.types.set('arg', want);
    vals.push({ __type__: 'CRef', ptr: makePtr(varRef(hold, 'arg', want, rt.alloc), 0, want), to: want });
  }
  return { target, vals };
}

/** thread・mutex・lock_guard・unique_lock・atomic・chrono の時間の変数の宣言（静的な検査の syncArgs） */
function* syncDecl(decl, env, rt, d, cd, fill) {
  const name = decl.id.name;
  const t = decl.ctype;
  const a = decl.syncArgs;
  let v;
  switch (t.kind) {
    case 'thread':
      if (decl.syncAdopt) {   // auto t = thread(f);・thread t2 = std::move(t1);（段階 2）
        v = yield rv(decl.syncAdopt, env, rt, d, cd);
        if (v.th) { rt.threads.rename(v.th, name); v.state = v.th.name.replace(/ \(.*\)$/, ''); }
        break;
      }
      v = a ? (yield spawnThread(a, decl, env, rt, d, cd, name)) : threadValue(null, 'no thread');
      break;
    case 'mutex': v = makeMutex(name); if (decl.pthreadUninit) v.m.uninit = true; break;   // C の関数の中の、初期化子のない pthread_mutex_t（段階 3）
    case 'condvar': v = makeCondVar(name); cvOf(v, decl.id); if (decl.pthreadUninit) v.cv.uninit = true; break;   // 段階 2
    case 'promise': v = makeFutureLike('promise', newSharedState()); break;
    case 'future':   // future<int> f = async(g);・auto f = p.get_future();・future<int> f;（空）
      v = decl.syncAdopt ? (yield rv(decl.syncAdopt, env, rt, d, cd)) : makeFutureLike('future', null);
      if (v.s?.task) rt.threads.rename(v.s.task, name);
      break;
    case 'lock': {
      // lock_guard・unique_lock は 1 つ、scoped_lock は 1 つ以上の mutex。unique_lock<mutex> lk(m, defer_lock); は lock しない（段階 2）
      const n = t.scoped ? a.length : 1;
      const ptrs = [], mvs = [];
      for (const mx of a.slice(0, n)) {
        const tok = rt.recorder.enter(mx, env, d, cd);
        const mp = yield addrOf(mx, env, rt, d, cd);
        const mv = locate(mp, T.mutex, mx.loc).get();
        rt.recorder.exit(tok, mv);
        mutexOf(mv, mx);
        ptrs.push(movePtr(mp, 0, T.mutex));
        mvs.push(mv);
      }
      const defer = !t.scoped && a.length === 2;
      if (n > 1) yield* rt.threads.lockAll(mvs.map(mv => mv.m), decl.loc);   // scoped_lock lk(a, b);：std::lock と同じ手順
      else if (!defer) yield* rt.threads.lock(mvs[0].m, decl.loc);
      for (const mv of mvs) syncMutexView(mv.m);
      v = { __type__: 'CLock', mutex: ptrs[0], owns: !defer };
      if (n > 1) v.more = ptrs.slice(1);   // scoped_lock の 2 つ目からの mutex（画面は owns a, b と見せる）
      Object.defineProperty(v, 'mx', { value: mvs[0], enumerable: false });
      Object.defineProperty(v, 'mxs', { value: mvs, enumerable: false });
      break;
    }
    case 'atomic':
      v = a.length ? convert((yield rv(a[0], env, rt, d, cd)), decay(a[0].ctype), t.of, a[0].loc) : fill === 'zero' ? zeroOf(t.of) : UNINIT;
      break;
    case 'duration': v = yield durationValue(t, a[0], env, rt, d, cd); break;
  }
  declareVar(env, name, t, rt, fill);
  env.bindings.set(name, v);
  if (['thread', 'lock', 'future', 'promise'].includes(t.kind)) { env.dtors.push({ syncVar: name, scope: env, type: t, loc: decl.loc }); noteHeapWrite(); }
}

/** chrono の時間の値（数。単位は型）：数か、別の単位の時間から */
function* durationValue(t, a, env, rt, d, cd) {
  const v = yield rv(a, env, rt, d, cd);
  const at = decay(a.ctype);
  if (isDuration(at)) return BigInt(Math.round(Number(v) * at.ms / t.ms));
  return BigInt(numeric(v));
}

/** thread(f, 1)・chrono::milliseconds(100)：一時的な値 */
function* syncTemp(node, env, rt, d, cd) {
  if (isDuration(node.ctype)) return (yield durationValue(node.ctype, node.args[0], env, rt, d, cd));
  return node.syncArgs ? (yield spawnThread(node.syncArgs, node, env, rt, d, cd, null)) : threadValue(null, 'no thread');
}

/** スコープの終わり：join も detach もしないスレッドは terminate、持っている unique_lock・lock_guard は unlock */
function* syncRelease(box, rt) {
  const v = box.scope.bindings.get(box.syncVar);
  if (box.type.kind === 'thread') {
    if (v?.th) throw terminateError(box.syncVar, v.th, box.loc);
    return;
  }
  if (box.type.kind === 'future') return (yield* releaseFuture(v, rt, box.loc));   // 段階 2：async の結果を待つ
  if (box.type.kind === 'promise') return releasePromise(v, rt);
  if (box.type.kind === 'vector') {   // vector<thread>・vector<future<int>>：前の要素から壊す（libstdc++ の _Destroy）
    for (const [i, x] of v.entries()) {
      if (x?.th) throw terminateError(`${box.syncVar}[${i}]`, x.th, box.loc);
      if (x?.s) yield* releaseFuture(x, rt, box.loc);
    }
    return;
  }
  if (v?.owns) {
    for (const mv of v.mxs ?? [v.mx]) {   // scoped_lock：持つ mutex を、渡した順に手放す（libstdc++）
      rt.threads.unlock(mv.m, box.loc);
      syncMutexView(mv.m);
    }
  }
}

/** cv.wait(lk)・cv.wait(lk, 述語)（段階 2）：述語があれば、本物と同じく while (!述語()) wait(lk); */
function* cvWaitCall(node, v, obj, env, rt, d, cd) {
  const cv = cvOf(v, obj);
  const la = node.arguments[0];
  const tok = rt.recorder.enter(la, env, d, cd);
  const lp = yield addrOf(la, env, rt, d, cd);
  const lk = locate(lp, la.ctype, la.loc).get();
  rt.recorder.exit(tok, lk);
  const pred = node.cvPred ? (yield rv(node.arguments[1], env, rt, d, cd)) : null;
  const m = lk.mx.m;
  for (;;) {
    if (pred) {
      const r = node.cvPred === 'closure' ? (yield callClosure(pred, [], rt, d, cd, node.loc, null, 'library'))
        : (yield callFunction(rt.functions.get(fnTarget(pred, node.loc).key), [], rt, d, cd, node.loc, { discarded: false }, null, 'library'));
      if (truthy(r, node.loc)) return undefined;
    }
    if (!lk.owns || m.owner !== rt.threads.cur) {
      throw new CRuntimeError('other', `${exprLabel(la)} は mutex を持っていません。lock していない unique_lock で wait を呼ぶのは未定義動作です（本物では止まったまま返らないことがあります。wait の前に lock します）`, node.loc,
        `std::condition_variable::wait called with unique_lock '${exprLabel(la)}' that does not own its mutex`);
    }
    yield* rt.threads.cvWait(cv, m, node.loc, () => syncMutexView(m));
    syncMutexView(m);
    if (!pred) return undefined;
  }
}

/** std::lock(a, b)（段階 2）：mutex か、まだ持っていない unique_lock を、デッドロックを避ける手順でまとめて lock する */
function* lockAllCall(node, env, rt, d, cd) {
  const ms = [], locks = [];
  for (const a of node.arguments) {
    const tok = rt.recorder.enter(a, env, d, cd);
    const p = yield addrOf(a, env, rt, d, cd);
    const x = locate(p, a.ctype, a.loc).get();
    rt.recorder.exit(tok, x);
    if (a.ctype.kind === 'mutex') { ms.push(mutexOf(x, a)); continue; }
    if (x.owns) throw libThrow('system_error', 'Resource deadlock avoided', node.loc, `${exprLabel(a)} はもう mutex を持っています（std::lock に渡す unique_lock は、defer_lock で作ったものにします）`);
    ms.push(x.mx.m);
    locks.push(x);
  }
  yield* rt.threads.lockAll(ms, node.loc);
  for (const m of ms) syncMutexView(m);
  for (const x of locks) x.owns = true;
  if (locks.length) noteHeapWrite();
  return undefined;
}

/** t.join()・m.lock()・lk.unlock()・c.load()・c.fetch_add(1)・d.count()（ADR-048） */
function* syncCall(node, env, rt, d, cd) {
  const name = node.syncMethod;
  const obj = node.callee.object;
  const t = obj.ctype;
  const p = obj.lvalue ? (yield addrOf(obj, env, rt, d, cd)) : null;
  const v = p ? locate(p, t, obj.loc).get() : (yield rv(obj, env, rt, d, cd));
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  const label = exprLabel(obj);
  if (t.kind === 'condvar' && name === 'wait') return (yield cvWaitCall(node, v, obj, env, rt, d, cd));   // 段階 2
  const a0 = node.arguments[0];
  let arg = a0 ? (yield rv(a0, env, rt, d, cd)) : undefined;
  if (a0) arg = isContainer(arg) || isCppString(arg) ? copyValue(arg) : convert(arg, decay(a0.ctype), t.kind === 'atomic' || t.kind === 'promise' ? t.of : decay(a0.ctype), a0.loc);
  switch (t.kind) {
    case 'thread':
      if (name === 'joinable') return !!v.th;
      if (!v.th) throw notJoinableError(label, name, v, node.loc);
      if (name === 'join') yield* rt.threads.join(v.th, node.loc);
      else rt.threads.detach(v.th);
      v.th = null;
      v.state = name === 'join' ? 'joined' : 'detached';
      noteHeapWrite();
      return undefined;
    case 'mutex': case 'lock': {
      const m = t.kind === 'mutex' ? mutexOf(v, obj) : v.mx.m;
      if (name === 'owns_lock') return !!v.owns;
      if (t.kind === 'lock' && name !== 'unlock' && v.owns) {   // 本物と同じく std::system_error（★10 案 a）
        throw libThrow('system_error', 'Resource deadlock avoided', node.loc, `${label} はもう mutex を持っています（unique_lock の lock は、unlock したあとにだけ使えます）`);
      }
      if (t.kind === 'lock' && name === 'unlock' && !v.owns) {
        throw libThrow('system_error', 'Operation not permitted', node.loc, `${label} は mutex を持っていないので、unlock できません`);
      }
      let r;
      if (name === 'lock') yield* rt.threads.lock(m, node.loc);
      else if (name === 'unlock') rt.threads.unlock(m, node.loc);
      else r = rt.threads.tryLock(m, node.loc);
      syncMutexView(m);
      if (t.kind === 'lock') { v.owns = name === 'unlock' ? false : name === 'lock' ? true : r; noteHeapWrite(); }
      return r;
    }
    case 'atomic': {
      const old = atomicLoad(p, t, node.loc, rt);
      if (name === 'load') return old;
      const nv = name === 'fetch_add' ? atomicArith('+', old, arg, t, node.loc) : name === 'fetch_sub' ? atomicArith('-', old, arg, t, node.loc) : arg;
      atomicStore(p, t, nv, node.loc, rt);
      return name === 'store' ? undefined : old;
    }
    case 'duration': return BigInt(v);
    case 'condvar': {   // 段階 2：notify_one・notify_all（★7 案 a：待ち始めた順に起こす）
      rt.threads.notify(cvOf(v, obj), name === 'notify_all');
      return undefined;
    }
    case 'future': {   // 段階 2：get・wait・valid
      if (name === 'valid') return !!v.s;
      const s = v.s;
      if (!s) throw futureError('No associated state', node.loc, `${label} には結果がありません（get は 1 回だけ呼べます。async・get_future で受け取っていない future は空です）`);
      if (s.deferred) {   // launch::deferred：get・wait を呼んだスレッドで、ここで動かす
        const run = s.deferred;
        s.deferred = null;
        refreshState(s);
        yield run(d, cd);
      } else yield* rt.threads.futureWait(s, label, node.loc);
      if (name === 'wait') return undefined;
      detachState(v);   // get は結果を取り出す（future は空になる）
      if (s.exc) throw new CppThrow(s.exc.value, s.exc.type, node.loc);   // タスクの中の例外を投げ直す
      return s.value;
    }
    case 'promise': {   // 段階 2：get_future・set_value
      const s = v.s;
      if (!s) throw futureError('No associated state', node.loc, `${label} は空の promise です（std::move でほかへ移したあとは使えません）`);
      if (name === 'get_future') {
        if (s.retrieved) throw futureError('Future already retrieved', node.loc, `${label}.get_future() は 1 回だけ呼べます`);
        s.retrieved = true;
        return makeFutureLike('future', s);
      }
      if (s.done) throw futureError('Promise already satisfied', node.loc, `${label} にはもう値を入れました（set_value は 1 回だけ呼べます）`);
      s.value = arg;
      rt.threads.futureSet(s);
      refreshState(s);
      return undefined;
    }
  }
  return undefined;
}


// ── 値 ─────────────────────────────────────────────────────────────────────────

/** 数としての値（char・bool を数に） */
const numeric = (v) => (v instanceof CChar ? v.code : typeof v === 'boolean' ? (v ? 1 : 0) : v);

function uninitError(where, loc) {
  return new CRuntimeError('uninit', `値を入れていない${where ? `変数 ${where} ` : '場所'}を読みました（C では、宣言しただけの変数の値は決まっていません）`, loc,
    `use of uninitialized value${where ? ` '${where}'` : ''}`);
}

/** 条件として真か */
/** 比較・&&・||・! の結果は、C++ では bool（cout << boolalpha << (a < b) は true・false と書く。ADR-052） */
function boolResult(n) {
  if (n.opCall) return false;
  return n.type === 'LogicalExpression' || (n.type === 'UnaryExpression' && n.operator === '!')
    || (n.type === 'BinaryExpression' && ['<', '>', '<=', '>=', '==', '!='].includes(n.operator));
}

function truthy(v, loc) {
  if (v === UNINIT) throw uninitError(null, loc);
  if (isStreamValue(v)) return !v.fail;   // while (cin >> x)（ADR-009）
  if (typeof v === 'boolean') return v;
  if (v instanceof CChar) return v.code !== 0;
  if (typeof v === 'bigint') return v !== 0n;
  if (v === null) return false;
  if (isPtr(v) || isFnValue(v)) return true;
  return v !== 0;
}

/**
 * 関数を指す値（関数の名前・関数へのポインタ。Phase 6a。ADR-010）。呼び出し先の値（JSFunction。画面は変数の列に載せない）と
 * 別の形にして、変数のビューに出す。名前ごとに 1 つ（== で比べられる）
 */
const isFnValue = (v) => v?.__type__ === 'CFnPtr';
function fnPointer(key, rt, loc = null) {
  let v = rt.fnPointers.get(key);
  if (!v) {
    const fn = rt.functions.get(key);
    if (!fn) {
      // 多重定義した関数の名前を、型の決まらない所で値として使った（静的な検査が選べなかった。g++ もエラーにする）
      if ([...rt.functions.keys()].some(k => k.startsWith(`${key}(`))) {
        throw new CCompileError(`多重定義した関数 ${key} を値として使うときは、関数へのポインタの型の変数に入れて、どれを使うかを決めます`, loc, `unable to resolve overloaded function '${key}'`);
      }
      throw new CCompileError(`関数 ${key} は宣言だけで、定義（本体）がありません`, loc, `undefined reference to \`${key}'`);
    }
    v = { __type__: 'CFnPtr', name: fn?.id.name ?? key, key };
    rt.fnPointers.set(key, v);
  }
  return v;
}

/** 値 v（型 from）を型 to に変換する */
export function convert(v, from, to, loc) {
  if (v === UNINIT) throw uninitError(null, loc);
  if (isStringType(to)) return isCppString(v) ? v.copy() : new CppString(readCString(v, loc));   // 値として写す・char * から作る
  if (isVector(to)) return copyAggregate(v);   // vector は値として写す（ADR-009 の追記 5c）
  if (isMap(to)) return copyMap(v);
  // pair<A, B> → pair<C, D>（make_pair("a", 1) を pair<string, int> に・map の要素を pair に。first・second をそれぞれ変換する。ADR-033）
  if (isPair(to) && isPair(from) && from !== to) {
    const out = makeStorage(to, 'zero');
    to.fields.forEach((f, i) => { out.fields[f.name] = convert(v.fields[f.name], from.fields[i].type, f.type, loc); });
    return out;
  }
  if (isSmart(to)) return smartConvert(v, from, to, loc);   // ADR-046
  if (isVoid(to)) return undefined;
  if (to === T.bool) return truthy(v, loc);
  if (isInteger(to)) {
    if (isIntPtr(v)) return wrapInt(v.offset, to);   // (intptr_t)p：数から作ったポインタは、元の数に戻る（ADR-048 段階 3）
    if (v === null && isPointer(from) && to.size === 8) return wrapInt(0, to);   // (intptr_t)NULL・(void *)(intptr_t)0 を戻したもの
    if (v === null || isPtr(v)) {
      throw new CRuntimeError('unsupported', 'ポインタを整数に変換することは、まだ対応していません', loc, 'conversion from pointer to integer is not supported');
    }
    let n = numeric(v);
    if (isFloating(from)) {
      if (!Number.isFinite(n)) throw floatToIntError(n, to, loc);
      n = Math.trunc(n);
      if (n > 2 ** 63 || n < -(2 ** 63)) throw floatToIntError(n, to, loc);
      if (to.size < 8 && !fitsInt(n, to)) throw floatToIntError(n, to, loc);
      if (to.size === 8) {
        const b = BigInt(n);
        if (b !== (to.signed ? BigInt.asIntN(64, b) : BigInt.asUintN(64, b))) throw floatToIntError(n, to, loc);
        return b;
      }
    }
    return wrapInt(n, to);
  }
  if (isFloating(to)) {
    if (v === null || isPtr(v)) throw new CRuntimeError('other', 'ポインタは小数に変換できません', loc, 'pointer value used where a floating-point was expected');
    const x = Number(numeric(v));
    return to === T.float ? Math.fround(x) : x;
  }
  if (isPointer(to)) {
    if (v === null) return null;
    if (isFnValue(v)) return v;   // 関数へのポインタ
    if (isPtr(v)) return v.to === to.to ? v : movePtr(v, 0, to.to);
    if (numeric(v) == 0) return null;   // 0 はヌルポインタ（0n も）
    // (void *)(intptr_t)1（pthread の引数・戻り値に数を入れる書き方。ADR-048 段階 3）：指す先のない、数を持ったポインタ
    if (isInteger(from) && from.size === 8) return makePtr(INT_BLOCK, Number(BigInt.asUintN(64, BigInt(numeric(v)))), to.to);
    throw new CRuntimeError('unsupported', '整数をポインタに変換することは、まだ対応していません（intptr_t を通すと、数をポインタに入れて、あとで取り出せます）', loc, 'conversion from integer to pointer is not supported');
  }
  return v;
}

function fitsInt(n, t) {
  const bits = t.size * 8;
  return t.signed ? n >= -(2 ** (bits - 1)) && n < 2 ** (bits - 1) : n >= 0 && n < 2 ** bits;
}

function floatToIntError(n, to, loc) {
  return new CRuntimeError('overflow', `小数 ${n} を ${typeName(to)} に変換しようとしましたが、${typeName(to)} の範囲に入りません`, loc,
    `${n} is outside the range of representable values of type '${typeName(to)}'`);
}

/** 整数を型 t の幅に折り返す（gcc と同じ。符号付きへの縮める変換も 2 の補数で折り返す） */
function wrapInt(n, t) {
  if (t.size === 8) {
    const b = typeof n === 'bigint' ? n : BigInt(n);
    return t.signed ? BigInt.asIntN(64, b) : BigInt.asUintN(64, b);
  }
  if (typeof n === 'bigint') n = Number(BigInt.asIntN(32, n));
  switch (t.size) {
    case 4: return t.signed ? n | 0 : n >>> 0;
    case 2: return t.signed ? (n << 16) >> 16 : n & 0xffff;
    case 1: return new CChar(t.signed ? (n << 24) >> 24 : n & 0xff);
  }
  return n;
}

function overflowError(a, op, b, t, loc) {
  const range = t.size === 8 ? '-9223372036854775808〜9223372036854775807' : '-2147483648〜2147483647';
  return new CRuntimeError('overflow',
    `${typeName(t)} の計算があふれました（${a} ${op} ${b} は ${typeName(t)} の範囲 ${range} に入りません）`, loc,
    `signed integer overflow: ${a} ${op} ${b} cannot be represented in type '${typeName(t)}'`);
}

function divZeroError(loc) {
  return new CRuntimeError('div-zero', '整数を 0 で割りました', loc, 'division by zero');
}

/** 算術の 2 項演算。x・y は型 t に変換済み */
function arith(op, x, y, t, loc) {
  if (isFloating(t)) {
    let r;
    switch (op) {
      case '+': r = x + y; break;
      case '-': r = x - y; break;
      case '*': r = x * y; break;
      case '/': r = x / y; break;
    }
    return t === T.float ? Math.fround(r) : r;
  }
  if (t.size === 8) {
    let r;
    switch (op) {
      case '+': r = x + y; break;
      case '-': r = x - y; break;
      case '*': r = x * y; break;
      case '/': if (y === 0n) throw divZeroError(loc); r = x / y; break;
      case '%': if (y === 0n) throw divZeroError(loc); r = x % y; break;
      case '&': r = x & y; break;
      case '|': r = x | y; break;
      case '^': r = x ^ y; break;
    }
    if (!t.signed) return BigInt.asUintN(64, r);
    if (r !== BigInt.asIntN(64, r)) throw overflowError(x, op, y, t, loc);
    return r;
  }
  // int・unsigned int（JS の number）
  let r;
  switch (op) {
    case '+': r = x + y; break;
    case '-': r = x - y; break;
    case '*': r = t.signed ? x * y : Math.imul(x, y) >>> 0; if (t.signed && Math.abs(r) > 2 ** 53) r = Number(BigInt(x) * BigInt(y)); break;
    case '/': if (y === 0) throw divZeroError(loc); r = Math.trunc(x / y); break;
    case '%': if (y === 0) throw divZeroError(loc); r = x % y; break;
    case '&': r = x & y; break;
    case '|': r = x | y; break;
    case '^': r = x ^ y; break;
  }
  if (!t.signed) return r >>> 0;
  if (r > 2147483647 || r < -2147483648) throw overflowError(x, op, y, t, loc);
  return r | 0;
}

function shift(op, x, n, t, loc) {
  const bits = t.size * 8;
  const count = Number(n);
  if (count < 0 || count >= bits) {
    throw new CRuntimeError('overflow', `シフトの幅 ${count} が、${typeName(t)} の幅（0〜${bits - 1}）の外です`, loc,
      `shift exponent ${count} is ${count < 0 ? 'negative' : `too large for ${bits}-bit type '${typeName(t)}'`}`);
  }
  const big = BigInt(x);
  if (op === '>>') return t.size === 8 ? big >> BigInt(count) : wrapInt(Number(big >> BigInt(count)), t);
  if (t.signed) {
    if (big < 0n) throw new CRuntimeError('overflow', `負の数 ${x} を左にシフトしました`, loc, `left shift of negative value ${x}`);
    const r = big << BigInt(count);
    if (r >= 1n << BigInt(bits - 1)) {
      throw new CRuntimeError('overflow', `${x} << ${count} は ${typeName(t)} に入りません`, loc, `left shift of ${x} by ${count} places cannot be represented in type '${typeName(t)}'`);
    }
    return t.size === 8 ? r : Number(r);
  }
  return wrapInt(t.size === 8 ? big << BigInt(count) : Number(BigInt.asUintN(32, big << BigInt(count))), t);
}

/** ポインタ p に n 個分（要素の大きさ × n バイト）を足す */
function ptrAdd(p, n, loc) {
  const k = Number(numeric(n));
  if (p === null) {
    if (k === 0) return null;
    throw new CRuntimeError('null', 'ヌルポインタ（NULL）に数を足しました', loc, 'applying non-zero offset to null pointer');
  }
  if (p === UNINIT) throw uninitError(null, loc);
  return movePtr(p, k * Math.max(p.to.size, 1), p.to);
}

// ── 変数 ───────────────────────────────────────────────────────────────────────

function scopeOf(name, env) {
  for (let e = env; e; e = e.parent) if (e.bindings.has(name)) return e;
  return null;
}

/** 変数を宣言する（箱を作り、型を記録する）。fill：'uninit'（ローカル変数）か 'zero'（グローバル変数） */
function declareVar(env, name, type, rt, fill) {
  const region = env === rt.global || env.kind === 'static' ? 'static' : 'stack';
  if (isArray(type) || isStruct(type) || isVector(type) || isMap(type)) {
    const c = makeStorage(type, fill, rt.alloc.meta(type, region, name));
    env.define(name, c);
    env.blocks.push(c);
  } else if (isStringType(type)) {
    env.define(name, new CppString());   // std::string は、宣言しただけでも空の文字列（ADR-009 の追記 5a）
  } else {
    env.define(name, fill === 'zero' || isSmart(type) ? zeroOf(type) : UNINIT);   // スマートポインタは宣言しただけでも空（ADR-046）
  }
  env.types.set(name, type);
  // 型の表は書くたびに新しいオブジェクトにする（記録はフレームを浅く写すので、前の記録は宣言の時点の型を持ち続ける。
  // 別のブロックで同じ名前・違う型の変数を宣言したとき、前の型が後の型に変わって見えないように）
  if (env.frame) env.frame.varTypes = { ...env.frame.varTypes, [name]: typeName(type) };
  else if (env.kind !== 'static') rt.globalTypes[name] = typeName(type);
}

/** 文字列リテラルの箱（同じリテラルは同じ箱。書き換えられない） */
function stringBlock(node, rt) {
  let b = rt.strings.get(node);
  if (!b) {
    const type = array(T.char, node.value.length + 1);
    b = makeStorage(type, 'zero', rt.alloc.meta(type, 'rodata', null));
    node.value.forEach((c, i) => { b[i] = new CChar((c << 24) >> 24); });
    rt.strings.set(node, b);
  }
  return b;
}

// ── 評価 ───────────────────────────────────────────────────────────────────────

/**
 * ノードを評価して記録する。exit() は ExitSignal を投げるが、各ノードの記録は閉じてから投げ直す
 * （トレースの enter/exit の対がそろうように）
 */
/** C++ の例外（throw。ADR-009 の追記 5c）。value：投げた値、type：その型 */
export class CppThrow extends Error {
  constructor(value, type, loc) {
    super('C++ exception');
    this.value = value;
    this.type = type;
    this.loc = loc;
  }
}

/** 標準の例外の値（runtime_error("…") など。what() は msg） */
function makeExc(name, msg) {
  return { __type__: 'CppException', __c: { ctype: EXCEPTIONS[name] }, msg: [...new TextEncoder().encode(msg)] };
}

/** ライブラリが投げる例外（at の範囲の外など）。what() の文面は libstdc++ と同じ */
function libThrow(name, msg, loc, hint = null) {
  const e = new CppThrow(makeExc(name, msg), EXCEPTIONS[name], loc);
  if (hint) e.hint = hint;   // 捕まえなかったときの説明に添える（スレッドの誤り。ADR-048 ★10）
  return e;
}

export function* evaluate(node, env, rt, depth = 0, callDepth = 0) {
  if (!node) return undefined;
  const rec = rt.recorder;
  const tok = rec.enter(node, env, depth, callDepth);
  let v;
  try {
    v = yield _eval(node, env, rt, depth, callDepth);
    if ((node.smartCopy || node.smartTemp) && isPtr(v)) smartAfter(node, v, rt);   // ADR-046
  } catch (e) {
    // exit() と C++ の例外は、このノードの記録を閉じてから投げ直す（トレースの enter と exit の対がそろうように）
    if (e instanceof ExitSignal || e instanceof CppThrow) rec.exit(tok, undefined);
    throw e;
  }
  rec.exit(tok, v instanceof GotoSignal ? undefined : v);   // goto の合図は値として記録しない（画面・ライブラリに出さない。ADR-049）
  return v;
}

/** 式の値（配列は先頭の要素へのポインタに。記録には配列そのものを残す） */
function* rv(node, env, rt, d, cd) {
  if (isArray(node.ctype)) {
    const tok = rt.recorder.enter(node, env, d, cd);
    const p = yield addrOf(node, env, rt, d, cd);
    rt.recorder.exit(tok, locate(p, node.ctype, node.loc).get());
    return movePtr(p, 0, node.ctype.of);
  }
  return yield evaluate(node, env, rt, d, cd);
}

/** 型 type の場所 p から読む（まだ値がなければ未定義動作） */
function load(p, type, loc) {
  const lv = locate(p, type, loc);
  if (raceWatch) noteAccess(p, lv, type, false, loc);
  const v = lv.get();
  if (v === UNINIT) throw uninitError(lv.where, loc);
  return v;
}

function store(p, type, v, loc) {
  const lv = locate(p, type, loc, { writing: true });
  if (raceWatch) noteAccess(p, lv, type, true, loc);
  if (isStruct(type) || isArray(type) || isVector(type) || isMap(type)) assignAggregate(lv.get(), v);
  else lv.set(v);
}

/**
 * 代入の左辺が、vector の要素をその場で選ぶ式か（v[i]・v.back()・v[i].x）。C++17 では代入の右辺を先に評価するので、右辺の中で
 * 領域を取り直しても（memo[n] = f(n - 1)）、左辺は新しい領域の要素になる。右辺のあとの場所にする関数を返す。参照・ポインタを通すもの（r・*p）は古い領域のまま（ADR-050）
 */
function placeAfterRight(node, p) {
  while (node.type === 'MemberExpression' && !node.arrow && !node.vecIndex && !node.opCall && !node.iterArrow && !isPointer(decay(node.object.ctype))) node = node.object;
  if (!(node.vecIndex || node.vectorMethod)) return (q) => q;
  const v = p.base;
  if (node.vectorMethod !== 'back' || !Array.isArray(v)) return refreshRegion;
  // v.back() = f()：右辺で要素の数が変わったら、あとの末尾の要素（deque は先頭の動かない番号から数える）
  const end = v.length + dqLo(v), es = Math.max(v.__c.ctype.of.size, 1);
  return (q) => {
    const k = v.length + dqLo(v) - end;
    return refreshRegion(k ? movePtr(q, k * es, q.to) : q);
  };
}

/** 左辺値の式の場所（ポインタ）。中の式（添字など）は評価して記録する */
function* addrOf(node, env, rt, d, cd) {
  const ev = (n) => rv(n, env, rt, d, cd);
  // 参照を返す関数の呼び出し（first(v) = 5・v[i] = 5・(a += b)。Phase 8）：返した参照の場所
  // 式評価のビューには、呼び出しの結果として、返した場所のいまの値を見せる（ADR-013 例 4）
  if (node.refReturn) {
    const tok = rt.recorder.enter(node, env, d, cd);
    const p = (node.opCall ? (yield callOperator(node, env, rt, d, cd)) : (yield call(node, env, rt, d, cd))).ptr;
    rt.recorder.exit(tok, locate(p, node.ctype, node.loc).get());
    return p;
  }
  switch (node.type) {
    case 'RangeTemp': return rangeTemp(node, env);   // 範囲 for の隠れた変数（ADR-039）
    case 'Identifier': {
      if (node.thisField) {   // メンバー関数の中のフィールド（this->count）
        const tp = thisOf(env);
        return movePtr(tp, node.thisField.offset, node.thisField.type);
      }
      const s = scopeOf(node.name, env);
      if (!s) throw new CCompileError(`${node.name} が見つかりません`, node.loc, `'${node.name}' undeclared`);
      const v = s.bindings.get(node.name);
      const type = s.types.get(node.name);
      if (v?.__type__ === 'CRef') return v.ptr;   // 参照：結び付けた先の場所
      if (isContainer(v)) return makePtr(v, 0, type);
      return makePtr(varRef(s, node.name, type, rt.alloc), 0, type);
    }
    case 'Literal':
      if (node.isString) return makePtr(stringBlock(node, rt), 0, node.ctype);
      break;
    case 'UnaryExpression':
      if (node.iterDeref) return iterPlace((yield ev(node.argument)), decay(node.argument.ctype), node.ctype, node.loc);   // *it（ADR-038）
      if (node.operator === '*') {
        const p = yield ev(node.argument);
        if (p === null || p === UNINIT) locate(p, node.ctype, node.loc);   // ヌル・未初期化のポインタの説明
        return movePtr(p, 0, node.ctype);
      }
      break;
    case 'MemberExpression': {
      if (node.computed && node.mapIndex) {
        const m = yield ev(node.object), mt = node.object.ctype, k = yield valueOf(node.property, mt.key, env, rt, d, cd);
        if (node.userCompare) return (yield mapSlotUser(m, mt, k, true, userLess(node.userCompare, { of: mt.key }, rt, d, cd, node.loc, null), rt, argName(node.property)));   // 構造体のキー（ADR-044）
        return (yield mapSlot(m, mt, k, true, node.loc));
      }
      if (node.computed) {
        let a = (yield ev(node.object)), i = (yield ev(node.property));
        if (node.stringIndex) return makePtr(a, Number(i), T.char);   // s[i]：文字列の中の文字（memory.js の stringElement）
        if (node.vecIndex) return elemPtrOf(a, Number(i), node.ctype);   // v[i]（memory.js の descend。deque は先頭の動かない番号から。ADR-043）
        if (node.iterIndex) { const q = iterMove(a, Number(numeric(i)), node.loc, 'subscript'); return movePtr(q, 0, node.ctype); }   // it[n]（ADR-038）
        if (node.swapped) [a, i] = [i, a];
        const p = ptrAdd(a, i, node.loc);
        if (p === null) locate(p, node.ctype, node.loc);
        return movePtr(p, 0, node.ctype);
      }
      const f = node.field;
      if (node.iterArrow) {   // it->first・it->x（ADR-038）
        const p = iterPlace((yield ev(node.object)), decay(node.object.ctype), f.owner ?? decay(node.object.ctype).to, node.loc);
        return movePtr(p, f.offset, f.type);
      }
      if (node.arrow) {
        const p = yield ev(node.object);
        if (p === null || p === UNINIT) locate(p, node.ctype, node.loc);
        return movePtr(p, f.offset, f.type);
      }
      if (node.object.lvalue) {
        const p = yield addrOf(node.object, env, rt, d, cd);
        return movePtr(p, f.offset, f.type);
      }
      // 関数の戻り値の構造体のフィールド（f().x）：一時的な箱
      const v = yield ev(node.object);
      const tmp = copyAggregate(v, rt.alloc.meta(node.object.ctype, 'stack', null));
      return makePtr(tmp, f.offset, f.type);
    }
  }
  if (node.type === 'CallExpression' && node.mapMethod) {
    let p;
    yield mapCall(node, env, rt, d, cd, (q) => { p = q; });
    return p;
  }
  if (node.type === 'CallExpression' && node.vectorMethod) {
    let p;
    yield vectorCall(node, env, rt, d, cd, (q) => { p = q; });
    return p;
  }
  if (node.type === 'CallExpression' && node.adapterMethod) {   // q.front() = 5・s.top()++（ADR-034）
    let p;
    yield adapterCall(node, env, rt, d, cd, (q) => { p = q; });
    return p;
  }
  if (node.type === 'CallExpression' && node.stringMethod) {
    let p;
    yield stringCall(node, env, rt, d, cd, (q) => { p = q; });
    return p;
  }
  throw new CCompileError('ここには変数・配列の要素など、値を入れる場所を書きます', node.loc, 'lvalue required');
}

/** イテレーターが指す要素の場所（*it・it->x。ADR-038）：使えるか・end() でないかを確かめる */
function iterPlace(it, t, elemType, loc) {
  if (isNodeIter(it)) return nodePlace(it, t.to, loc);
  const p = derefIter(it, loc);
  return movePtr(p, 0, elemType);
}

/** goto 名前;（ADR-049）：ラベルを持つブロックまで、break と同じく合図として返す */
class GotoSignal { constructor(label) { this.label = label; } }

const isSignal = (r) => r instanceof ReturnSignal || r instanceof BreakSignal || r instanceof ContinueSignal || r instanceof GotoSignal;

function* _eval(node, env, rt, depth, callDepth) {
  const d = depth + 1;
  const ev = (n, e = env) => evaluate(n, e, rt, d, callDepth);
  const val = (n, e = env) => rv(n, e, rt, d, callDepth);

  switch (node.type) {
    case 'Program': return (yield runProgram(node, env, rt, d, callDepth));

    case 'BlockStatement': {
      // static の変数を持つブロック：残るスコープ（runProgram で作った）を、いまのスコープとブロックの間につなぐ
      // （入るたびに親をつなぎ直し、出るときに戻す。再帰で入れ子に入っても戻る）
      const st = !node.functionBody ? node.staticScope : null;
      const savedParent = st?.parent;
      if (st) { st.parent = env; noteHeapWrite(); }   // static のスコープのつなぎ直し（外側のフレームの見え方が変わる。write-tracking.js）
      const benv = node.functionBody ? env : new CScope(st ?? env, 'block');
      try {
        let result;
        try {
          const marks = [];   // 文ごとの、その文を始めたときのデストラクタの印の数（後ろへの goto で、ラベルより後に作ったものを壊す）
          for (let i = 0; i < node.body.length;) {
            const s = node.body[i];
            // 関数の中の static の変数は、プログラムの始まりに作ってある（runProgram）。宣言の行には命令がない（gcc も同じ）
            if (s.localStatic) { i++; continue; }
            marks[i] = benv.dtors.length;
            const r = yield ev(s, benv);
            if (r instanceof GotoSignal && node.labelIndex?.has(r.label)) { i = yield gotoWithin(node, benv, marks, i, node.labelIndex.get(r.label), rt, d, callDepth); continue; }
            if (isSignal(r)) { result = r; break; }
            i++;
          }
        } catch (e) {
          // 例外がブロックを抜ける：作ったオブジェクトのデストラクタを呼んでから、外へ（C++ の RAII）
          if (e instanceof CppThrow && !node.functionBody) (yield runDtors(benv, rt, d, callDepth, 'unwind'));
          throw e;
        }
        // ブロックを出る（ふつうに・break・return で）：作ったオブジェクトのデストラクタを、作った逆の順に（関数の本体は callFunction で）
        if (!node.functionBody) (yield runDtors(benv, rt, d, callDepth));
        return result;
      } finally {
        if (!node.functionBody) killScope(benv);
        if (st) { st.parent = savedParent; noteHeapWrite(); }
      }
    }
    case 'EmptyStatement': return undefined;
    case 'ExpressionStatement': {
      const r = yield ev(node.expression);
      if (r?.__type__ === 'CSync' && r.kind === 'future' && r.s) yield* releaseFuture(r, rt, node.loc);   // async(f);：一時的な future が、文の終わりでタスクを待つ（段階 2）
      yield destroyTemps(rt, d, callDepth);   // 文の終わり：一時的なオブジェクトのデストラクタ（Counter(3).get(); など）
      return r;
    }

    case 'VariableDeclaration': {
      for (const decl of node.declarations) {
        if (decl.bindNames) { yield bindingDeclaration(decl, env, rt, d, callDepth); continue; }   // auto [a, b] = p;（ADR-035）
        if (decl.syncArgs !== undefined) { yield syncDecl(decl, env, rt, d, callDepth, node.global || node.static ? 'zero' : 'uninit'); continue; }   // thread・mutex など（ADR-048）
        const name = decl.id.name;
        const type = decl.ctype;
        if (decl.streamInit !== undefined) {   // stringstream ss;・istringstream in(s);（ADR-052）：中身の文字列を求めてから、変数にストリームの値を置く
          const text = decl.streamInit ? textBytes((yield rv(decl.streamInit, env, rt, d, callDepth)), decay(decl.streamInit.ctype), decl.loc) : [];
          declareVar(env, name, type, rt, 'zero');
          const sv = makeStringStream(type, name);
          setStreamText(sv, text);
          env.bindings.set(name, sv);
          continue;
        }
        // 初期化子を評価してから変数を作る（初期化の途中の値を見せない。gdb でも、戻り値の構造体は変数に直接書かれる）
        if (decl.ctor !== undefined && !decl.init) {
          // クラスのオブジェクト：箱を作ってから、コンストラクタで初期化する（ADR-009 の追記 5b）
          // 引数を先に求める（作りかけのオブジェクトを、宣言の行で見せない。gdb と同じ）
          const args = decl.ctor ? (yield argValues(decl.ctorArgs ?? [], rt.functions.get(decl.ctor), decl.defaultArgs ?? [], env, rt, d, callDepth)) : null;
          declareVar(env, name, type, rt, node.global || node.static ? 'zero' : 'uninit');
          const box = env.bindings.get(name);
          if (decl.ctor) {
            unconstructStrings(box, type);
            yield callFunction(rt.functions.get(decl.ctor), args, rt, d, callDepth, decl.loc, null, makePtr(box, 0, type));
          } else (yield initMembersDefault(box, type, rt, d, callDepth));
          if (decl.needsDtor) env.dtors.push(box);
          continue;
        }
        if (decl.arrayElem && decl.init) {
          // クラスの配列を { } で初期化（ADR-021）：要素はその場で作る（gdb でも、作っている途中の配列が見える）
          declareVar(env, name, type, rt, node.global || node.static || !decl.arrayCtor ? 'zero' : 'uninit');
          yield initAggregate(env.bindings.get(name), type, decl.init, env, rt, d, callDepth);
          yield constructArray(env, env.bindings.get(name), decl, rt, d, callDepth);
          continue;
        }
        const v = decl.mapInit ? (yield buildMap(decl.mapInit, type, env, rt, d, callDepth))
          : decl.vecInit ? (yield buildVector(decl.vecInit, type, env, rt, d, callDepth))
          : !decl.init ? undefined
            : isRef(type) ? (yield refTo(decl.init, type, env, rt, d, callDepth))
              : (yield initialValue(env, type, decl.init, rt, d, callDepth));
        declareVar(env, name, type, rt, node.global || node.static ? 'zero' : 'uninit');
        if (decl.init || decl.vecInit || decl.mapInit) {
          if (isArray(type) || isStruct(type) || isVector(type) || isMap(type)) assignAggregate(env.bindings.get(name), v);
          else env.bindings.set(name, v);
        }
        if (decl.arrayElem) (yield constructArray(env, env.bindings.get(name), decl, rt, d, callDepth));
        if (decl.needsDtor) env.dtors.push(env.bindings.get(name));
        if (isVector(type) && (isThreadType(type.of) || type.of.kind === 'future')) { env.dtors.push({ syncVar: name, scope: env, type, loc: decl.loc }); noteHeapWrite(); }   // vector<thread>（ADR-048）・vector<future<int>>（段階 2）
        if (ownsDtor(type)) { env.dtors.push({ smartVar: name, scope: env, type, loc: decl.loc }); noteHeapWrite(); }   // スコープの終わりに指す先を手放す（ADR-046）・要素を壊す（ADR-047）
      }
      yield destroyTemps(rt, d, callDepth);
      return undefined;
    }

    case 'IfStatement':
      if (truthy((yield val(node.test)), node.test.loc)) return (yield ev(node.consequent));
      return node.alternate ? (yield ev(node.alternate)) : undefined;

    case 'WhileStatement':
      while (truthy((yield val(node.test)), node.test.loc)) {
        const r = yield ev(node.body);
        if (r instanceof BreakSignal) break;
        if (r instanceof ContinueSignal) continue;
        if (isSignal(r)) return r;
      }
      return undefined;

    case 'DoWhileStatement':
      do {
        const r = yield ev(node.body);
        if (r instanceof BreakSignal) break;
        if (r instanceof ContinueSignal) continue;
        if (isSignal(r)) return r;
      } while (truthy((yield val(node.test)), node.test.loc));
      return undefined;

    case 'ForStatement': {
      const fenv = new CScope(env, 'block');
      try {
        if (node.init) (yield ev(node.init, fenv));
        for (;;) {
          if (node.test && !truthy((yield rv(node.test, fenv, rt, d, callDepth)), node.test.loc)) break;
          const r = yield ev(node.body, fenv);
          if (r instanceof BreakSignal) break;
          if (isSignal(r) && !(r instanceof ContinueSignal)) return r;
          if (node.update) (yield ev(node.update, fenv));
        }
      } finally {
        killScope(fenv);
      }
      return undefined;
    }

    case 'ForOfStatement': return (yield forOf(node, env, rt, d, callDepth));
    case 'ThrowStatement': {
      if (!node.argument) {   // throw;：いま捕まえている例外を投げ直す
        const cur = rt.caught?.at(-1);
        if (!cur) throw new CRuntimeError('uncaught', '投げ直す例外がありません（throw; は catch の中で使います）', node.loc, 'terminate called without an active exception');
        throw new CppThrow(cur.value, cur.type, node.loc);
      }
      const v = yield rv(node.argument, env, rt, d, callDepth);
      yield destroyTemps(rt, d, callDepth);
      throw new CppThrow(isStruct(node.throwType) ? copyAggregate(v) : copyValue(v), node.throwType, node.loc);
    }
    case 'TryStatement': return (yield tryStatement(node, env, rt, d, callDepth));

    case 'SwitchStatement': {
      const v = Number(numeric((yield val(node.discriminant))));
      let idx = node.cases.findIndex(c => !c.default && c.test.constValue === v);
      if (idx < 0) idx = node.cases.findIndex(c => c.default);
      if (idx < 0) return undefined;
      const senv = new CScope(env, 'block');
      try {
        const c = node.cases[idx];
        // 当てはまった case（ラベルの位置）で止まる（JavaVisualizer の CaseMatch と同じ）
        rt.recorder.record({ type: 'CaseMatch', loc: c.head.loc, end: c.head.end }, senv, d, callDepth, () => v);
        for (let k = idx; k < node.cases.length; k++) {
          for (const s of node.cases[k].consequent) {
            if (s.localStatic) continue;   // BlockStatement と同じ（runProgram で作ってある）
            const r = yield ev(s, senv);
            if (r instanceof BreakSignal) return undefined;
            if (isSignal(r)) return r;
          }
        }
      } finally {
        killScope(senv);
      }
      return undefined;
    }

    case 'LabeledStatement': return undefined;   // ラベルだけの印（続く文は、ブロックの次の文。ADR-049）
    case 'GotoStatement': return new GotoSignal(node.label.name);
    case 'BreakStatement': return new BreakSignal();
    case 'ContinueStatement': return new ContinueSignal();
    case 'ReturnStatement': {
      const fn = env.fn;
      vaCheckEnded(env, rt, node.loc);   // va_start したのに va_end していない（ADR-031）
      if (!node.argument) return new ReturnSignal(undefined);
      // 参照を返す関数（Phase 8）：値でなく、変数の場所（参照）を返す
      if (isRef(fn.returnType) && !isStream(fn.returnType.to)) {
        const ref = yield refTo(node.argument, fn.returnType, env, rt, d, callDepth);
        yield destroyTemps(rt, d, callDepth);
        return new ReturnSignal(ref);
      }
      if (node.argument.copyCtor && isStruct(fn.returnType)) {   // 写すコンストラクタを呼んで返す（ADR-020。移すときもクラスの決まりで）
        const r = yield copyOf(node.argument, fn.returnType, env, rt, d, callDepth, node.moveOut);
        yield destroyTemps(rt, d, callDepth);
        return new ReturnSignal(r);
      }
      const v = yield val(node.argument);
      const r = isStruct(fn.returnType) ? copyAggregate(v) : convert(v, decay(node.argument.ctype), fn.returnType, node.loc);
      // すべての return が同じローカルのオブジェクトを返す：g++ は写さずにそのまま呼び出し元へ渡す（NRVO）。ここではデストラクタを呼ばない
      if (node.nrvo && isStruct(fn.returnType) && isContainer(v) && v.__c.region === 'stack') { v.__c.elided = true; noteHeapWrite(); }
      else if (node.nrvo && ownsDtor(fn.returnType)) elideSmart(env, node.argument.name);   // vector<C> のローカル変数をそのまま渡す：要素を壊さない（ADR-047）
      // 値で受け取った引数・ほかのローカル変数を返す：中身を返り値へ移す（ADR-019。string・vector・map は空になる）
      if (node.moveOut && isSmart(fn.returnType)) elideSmart(env, node.argument.name);   // return p;：持ち主を返り値へ渡す（g++ は p をそのまま返す。スコープの終わりに手放さない。ADR-046）
      else if (node.moveOut) { moveFrom(v, fn.returnType); noteHeapWrite(); }
      yield destroyTemps(rt, d, callDepth);
      return new ReturnSignal(r);
    }

    // ── 式 ──
    case 'Literal':
      if (node.isString) return stringBlock(node, rt);
      return node.value;

    case 'ThisExpression': return thisOf(env);
    case 'LambdaExpression': return (yield makeClosure(node, env, rt, d, callDepth));
    case 'ConstructExpression': return (yield construct(node, env, rt, d, callDepth));
    case 'PairConvert': return convert((yield val(node.argument)), decay(node.argument.ctype), node.ctype, node.loc);   // ADR-033
    case 'RangeTemp': return load(rangeTemp(node, env), node.ctype, node.loc);   // 範囲 for の隠れた変数（ADR-039）
    case 'Identifier': {
      if (node.thisField) return load((yield addrOf(node, env, rt, d, callDepth)), node.ctype, node.loc);   // this-> を省いたフィールド
      if (node.stream) return rt.streams[node.stream];
      if (node.manip) return makeManip(node.manip);   // fixed・left・hex など（ADR-052）
      if (node.enumValue !== undefined) return node.enumValue;
      if (node.funcName) return fnPointer(node.fnKey ?? node.funcName, rt, node.loc);   // 関数の名前を値として使う：関数へのポインタ
      const s = scopeOf(node.name, env);
      // 自分の初期化子の中の自分（int x = x;）：まだ値がない
      if (!s) throw uninitError(node.name, node.loc);
      const v = s.bindings.get(node.name);
      if (raceWatch && v?.__type__ !== 'CRef' && !isSyncType(node.ctype)) raceWatch.access(s, node.name, false, node.loc, node.name);   // データ競合（ADR-048）
      if (raceWatch && isAtomic(node.ctype)) rt.threads.atomic(atomicSyncOf(s, node.name));   // atomic の読み出し（load）は同期
      if (v === UNINIT) throw uninitError(node.name, node.loc);
      if (v?.__type__ === 'CRef') return load(v.ptr, v.to, node.loc);   // 参照：結び付けた先の値
      return v;
    }

    case 'MemberExpression':
    case 'UnaryExpression':
      if (node.opCall) return refValue(node, (yield callOperator(node, env, rt, d, callDepth)));   // -v（operator-。Phase 7c）・v[i]（Phase 8）
      if (node.type === 'UnaryExpression' && node.operator === '*' && isFunc(node.ctype)) return fnTarget((yield val(node.argument)), node.loc);   // (*f)：指す関数
      if (node.type === 'MemberExpression' || node.operator === '*') {
        return load((yield addrOf(node, env, rt, d, callDepth)), node.ctype, node.loc);
      }
      return yield unary(node, env, rt, d, callDepth);

    case 'BinaryExpression':
      if (node.opCall) return refValue(node, (yield callOperator(node, env, rt, d, callDepth)));   // a + b・cout << v（演算子の多重定義。Phase 7c）
      if (node.stream) return (yield streamOp(node, env, rt, d, callDepth));
      if (node.smartCompare) {   // p == nullptr・p != q（ADR-046）：指す先が同じか
        const a = (yield val(node.left)), b = (yield val(node.right));
        const same = (isPtr(a) ? a : null) === null || (isPtr(b) ? b : null) === null ? !isPtr(a) && !isPtr(b) : a.base === b.base && a.offset === b.offset;
        return (node.operator === '==') === same;
      }
      if (node.pairCompare) return pairCompare(node.operator, (yield val(node.left)), (yield val(node.right)), decay(node.left.ctype), node.loc) ? 1 : 0;   // ADR-033
      return binary(node, (yield val(node.left)), (yield val(node.right)), node.loc);

    case 'LogicalExpression': {
      const a = truthy((yield val(node.left)), node.left.loc);
      if (node.operator === '&&' ? !a : a) return node.operator === '&&' ? 0 : 1;
      return truthy((yield val(node.right)), node.right.loc) ? 1 : 0;
    }

    case 'ConditionalExpression': {
      const branch = truthy((yield val(node.test)), node.test.loc) ? node.consequent : node.alternate;
      return convert((yield val(branch)), decay(branch.ctype), node.ctype, node.loc);
    }

    case 'AssignmentExpression': {
      if (node.threadAssign) {   // t = thread(f)（ADR-048）：前のスレッドを join も detach もしていなければ terminate
        const p = yield addrOf(node.left, env, rt, d, callDepth);
        const v = yield val(node.right);
        const slot = locate(p, node.left.ctype, node.loc);
        const old = slot.get();
        if (old?.th) throw terminateError(exprLabel(node.left), old.th, node.loc, true);
        if (old?.s) yield* releaseFuture(old, rt, node.loc);   // f = async(g);（段階 2）：前の future の async の終わりを待つ
        if (v.th) { rt.threads.rename(v.th, exprLabel(node.left)); v.state = v.th.name.replace(/ \(.*\)$/, ''); }
        if (v.s?.task) rt.threads.rename(v.s.task, exprLabel(node.left));
        store(p, node.left.ctype, v, node.loc);
        return v;
      }
      if (node.opCall) return refValue(node, (yield callOperator(node, env, rt, d, callDepth)));   // a += b（operator+=。Phase 7c）・a = b（Phase 8）
      if (node.hashListAssign) return (yield hashListAssign(node, env, rt, d, callDepth));   // unordered の s = {…}（ADR-040）
      if (node.atomicOp) {   // c = 5・c += 2（atomic。ADR-048）
        const p = yield addrOf(node.left, env, rt, d, callDepth);
        const at = node.left.ctype;
        const r = convert((yield val(node.right)), decay(node.right.ctype), at.of, node.loc);
        const nv = node.operator === '=' ? r : atomicArith(node.operator.slice(0, -1), atomicLoad(p, at, node.loc, rt), r, at, node.loc);
        atomicStore(p, at, nv, node.loc, rt);
        return nv;
      }
      let p = yield addrOf(node.left, env, rt, d, callDepth);
      const lt = node.left.ctype;
      const later = placeAfterRight(node.left, p);
      if (node.operator === '=') {
        const v = convert((yield val(node.right)), decay(node.right.ctype), lt, node.loc);
        p = later(p);
        if (node.smartAssign) {   // p = …（ADR-046）：新しい値を入れてから、前に指していた先を手放す
          const old = locate(p, lt, node.loc).get();
          store(p, lt, v, node.loc);
          if (old !== v) yield releaseSmart(old, lt, rt, d, callDepth, null, node.loc);
          return v;
        }
        if (node.dtorAssign) {   // v = w・v = move(w)（ADR-046・ADR-047）：前の中身のうち、本物の代入が壊すものを壊す
          const old = snapshot(locate(p, lt, node.loc).get(), lt);
          store(p, lt, v, node.loc);
          const now = locate(p, lt, node.loc).get();
          if (node.dtorAssign === 'move' && isStruct(lt) && isContainer(v) && v !== now) { moveFrom(v, lt); noteHeapWrite(); }   // 右辺の一時的な値から移す（文の終わりに、移したあとの値を壊す）
          if (node.dtorAssign === 'move') yield moveAssignLoss(old, now, lt, rt, d, callDepth);
          else yield copyAssignLoss(old, now, lt, rt, d, callDepth);
          return now;
        }
        store(p, lt, v, node.loc);
        return isStruct(lt) ? locate(p, lt, node.loc).get() : v;
      }
      let old = load(p, lt, node.loc);
      const right = yield val(node.right);
      const q = later(p);
      if (q !== p) { p = q; old = load(p, lt, node.loc); }
      const r = binaryOp(node.operator.slice(0, -1), old, lt, right, decay(node.right.ctype), node.opType, node.loc);
      const v = convert(r, node.opType, lt, node.loc);
      store(p, lt, v, node.loc);
      return v;
    }

    case 'UpdateExpression': {
      if (node.opCall) return refValue(node, (yield callOperator(node, env, rt, d, callDepth)));   // ++v・v++（operator++。Phase 8）
      if (node.atomicOp) {   // ++c（atomic。ADR-048）：読んで書くのをひとまとまりに（桁あふれは折り返す）
        const p = yield addrOf(node.argument, env, rt, d, callDepth);
        const at = node.argument.ctype;
        const old = atomicLoad(p, at, node.loc, rt);
        const nv = atomicArith(node.operator === '++' ? '+' : '-', old, 1, at, node.loc);
        atomicStore(p, at, nv, node.loc, rt);
        return node.prefix ? nv : old;
      }
      const p = yield addrOf(node.argument, env, rt, d, callDepth);
      const t = node.argument.ctype;
      const old = load(p, t, node.loc);
      const delta = node.operator === '++' ? 1 : -1;
      let nv;
      if (isPointer(t)) nv = ptrAdd(old, delta, node.loc);
      else if (isRandomIter(t)) nv = iterMove(old, delta, node.loc, delta > 0 ? 'increment' : 'decrement');   // ++it（ADR-038）
      else if (isIter(t)) nv = nodeStep(old, delta, node.loc);
      else if (isFloating(t)) nv = convert(old + delta, T.double, t, node.loc);
      else if (t === T.bool) nv = node.operator === '++' ? true : !old;
      else {
        const pt = promote(t);
        nv = convert(arith('+', convert(old, t, pt), pt.size === 8 ? BigInt(delta) : delta, pt, node.loc), pt, t, node.loc);
      }
      store(p, t, nv, node.loc);
      return node.prefix ? nv : old;
    }

    case 'CastExpression': return convert((yield val(node.argument)), decay(node.argument.ctype), node.targetType, node.loc);

    case 'SizeofExpression': return BigInt(node.sizeValue);

    case 'SequenceExpression': {
      let v;
      for (const e of node.expressions) v = (yield val(e));
      return v;
    }

    case 'CallExpression': return refValue(node, node.opCall ? (yield callOperator(node, env, rt, d, callDepth)) : (yield call(node, env, rt, d, callDepth)));   // 関数オブジェクト（ADR-014）
    case 'NewExpression': {
      const p = yield newExpr(node, env, rt, d, callDepth);
      if (node.smart) {   // make_unique・make_shared（ADR-046）：作った箱の持ち主
        Object.assign(p.base.__c, { owner: node.smart, maker: `make_${node.smart}` }, node.smart === 'shared' ? { useCount: 1 } : {});
        noteHeapWrite();
      }
      return p;
    }
    case 'DeleteExpression': return (yield deleteExpr(node, (yield val(node.argument)), rt, d, callDepth));
  }
  throw new CCompileError(`まだ対応していない構文です（${node.type}）`, node.loc, `unsupported ${node.type}`);
}

/**
 * 参照を式 node に結び付ける（ADR-009 の追記 5a）。node.refBind が 'lvalue' なら式の場所に、'temp'（const の参照）なら
 * 式の結果を入れた一時的な場所に。{ __type__: 'CRef', ptr, to } を返す（スコープに置き、読み書きはその場所を通す）
 */
function* refTo(node, type, env, rt, d, cd) {
  let p;
  if (node.refBind === 'lvalue') {
    const tok = rt.recorder.enter(node, env, d, cd);
    p = yield addrOf(node, env, rt, d, cd);
    rt.recorder.exit(tok, locate(p, type.to, node.loc).get());
  } else {
    const v = convert((yield rv(node, env, rt, d, cd)), decay(node.ctype), type.to, node.loc);
    const boxType = array(type.to, 1);
    const box = makeStorage(boxType, 'zero', rt.alloc.meta(boxType, 'stack', null));
    box[0] = v;
    p = makePtr(box, 0, type.to);
  }
  return { __type__: 'CRef', ptr: movePtr(p, 0, type.to), to: type.to };
}

/** new T・new T(値)・new T[n]（ADR-009 の追記 5a）。malloc と同じヒープの箱に、確保の仕方（new・new[]）を記録する */
function* newExpr(node, env, rt, d, cd) {
  const t = node.allocType;
  let n = 1;
  if (node.count) {
    const c = yield rv(node.count, env, rt, d, cd);
    n = Number(c);
    if (n < 0) throw new CRuntimeError('uncaught', `new T[n] の n が負の数（${n}）です`, node.count.loc, 'std::bad_array_new_length').cpp('std::bad_array_new_length', 'std::bad_array_new_length');
    if (n * t.size > 1 << 24) throw new CRuntimeError('unsupported', `確保する大きさ（${n * t.size} バイト）が大きすぎます`, node.loc, 'requested allocation size exceeds maximum supported size');
  }
  const init = node.init?.length === 1 && !node.aggregate && !isStruct(t) ? convert((yield rv(node.init[0], env, rt, d, cd)), decay(node.init[0].ctype), t, node.loc) : undefined;
  const type = !node.count && isStruct(t) ? t : array(t, n);
  const meta = rt.alloc.meta(type, 'heap', null);
  meta.bytes = n * t.size;
  meta.allocLine = node.loc?.line ?? null;
  meta.allocKind = node.count ? 'new[]' : 'new';
  // new T() と new T(値) は値を入れる。new T・new T[n] の数の箱は値が決まらない（C と同じく ? と見せ、読めば止める）
  const block = makeStorage(type, node.init && !t.cls ? 'zero' : 'uninit', meta);
  if (init !== undefined) block[0] = init;
  rt.alloc.heapBlocks.push(block);
  if (node.aggregate) {   // new Point{1, 2}：フィールドを順に（残りは 0）
    for (const f of t.fields) if (!isContainer(block.fields[f.name]) && !isCppString(block.fields[f.name])) block.fields[f.name] = (yield valueOf(null, f.type, env, rt, d, cd));
    const inits = node.init ?? [];
    for (let i = 0; i < inits.length; i++) {
      const a = inits[i];
      store(makePtr(block, t.fields[i].offset, t.fields[i].type), t.fields[i].type, (yield valueOf(a, t.fields[i].type, env, rt, d, cd)), a.loc);
    }
    return makePtr(block, 0, t);
  }
  if (isStruct(t) && t.cls) {   // new Counter("b")・new Counter[3]：コンストラクタ（ADR-009 の追記 5b）
    const ctor = node.ctor ? rt.functions.get(node.ctor) : null;
    for (let i = 0; i < n; i++) {
      const p = makePtr(block, i * t.size, t);
      // make_unique・make_shared のコンストラクタはライブラリの中から呼ぶ（site 'implicit'：gdb の道具は止まらない。ADR-046）
      if (ctor) (yield callFunction(ctor, (yield argValues(node.count ? [] : node.init ?? [], ctor, node.defaultArgs ?? [], env, rt, d, cd)), rt, d, cd, node.loc, null, p, node.count ? `new[]:${node.loc.line}:${node.loc.column}` : node.smart ? 'implicit' : null));
      else (yield initMembersDefault(locate(p, t, node.loc).get(), t, rt, d, cd));
    }
  }
  return makePtr(block, 0, t);
}

/** delete p・delete[] p（ADR-009 の追記 5a）。new と delete、new[] と delete[] の組が合わないのは未定義動作（ASan と同じ文面） */
function* deleteExpr(node, p, rt, d = 0, cd = 0) {
  if (p === null) return undefined;
  if (p === UNINIT) throw new CRuntimeError('uninit', '値を入れていないポインタを delete しようとしました', node.loc, 'delete of an uninitialized pointer');
  const b = p.base;
  const op = node.isArray ? 'delete[]' : 'delete';
  if (isVarRef(b) || b.__c.region !== 'heap' || p.offset !== 0) {
    throw new CRuntimeError('bad-free', `new で確保した領域の先頭でないものを ${op} しようとしました`, node.loc, 'attempting free on address which was not malloc()-ed');
  }
  if (b.__c.freed) throw new CRuntimeError('double-free', `${b.__c.owner ? `${b.__c.owner}_ptr が解放した領域を ${op} しようとしました（二重解放）` : `同じ領域を 2 回 ${op} しようとしました（二重解放）`}`, node.loc, 'attempting double-free');
  if (b.__c.owner) {   // p.get() を delete（ADR-046）：スマートポインタもあとで解放する
    throw new CRuntimeError('double-free', `${b.__c.owner}_ptr が持っている領域を ${op} しました（${b.__c.owner}_ptr もあとで解放するので、二重解放になります。手放すときは reset() を使います）`, node.loc, 'attempting double-free');
  }
  const kind = b.__c.allocKind ?? 'malloc';
  const want = node.isArray ? 'new[]' : 'new';
  if (kind !== want) {
    const how = { malloc: 'malloc', new: 'new', 'new[]': 'new[]' }[kind];
    const fix = kind === 'malloc' ? 'malloc の領域は free で解放します' : kind === 'new[]' ? 'new[] の領域は delete[] で解放します' : 'new の領域は delete で解放します（[] を付けない）';
    throw new CRuntimeError('bad-free', `${how} で確保した領域を ${op} しようとしました（${fix}）`, node.loc,
      `alloc-dealloc-mismatch (${kind === 'malloc' ? 'malloc' : `operator ${kind}`} vs operator ${op})`);
  }
  // 基底クラスへのポインタで派生クラスのオブジェクトを delete（Phase 7）：デストラクタが virtual なら実際の型から壊す。
  // virtual でなければ、派生クラスの部分が壊されない（未定義動作）
  const actual = b.__c.ctype;
  if (!node.isArray && isStruct(p.to) && isStruct(actual) && actual !== p.to && isBaseOf(p.to, actual)) {
    if (!p.to.virtualDtor) {
      throw new CRuntimeError('other', `基底クラス ${p.to.tag} へのポインタで、${actual.tag} のオブジェクトを delete しました。${p.to.tag} のデストラクタが virtual でないので、${actual.tag} の部分が壊されません（virtual ~${p.to.tag}() と書きます）`, node.loc,
        `deleting object of polymorphic class type '${p.to.tag}' which has non-virtual destructor might cause undefined behavior`);
    }
    yield destroy(makePtr(b, 0, actual), actual, rt, d, cd);
    b.__c.freed = true;
    noteHeapWrite();
    return undefined;
  }
  if (node.dtorType) {   // デストラクタ（new[] なら後ろの要素から）
    const t = node.dtorType;
    const n = node.isArray ? b.length : 1;
    for (let i = n - 1; i >= 0; i--) (yield destroy(makePtr(b, i * t.size, t), t, rt, d, cd, node.isArray ? `delete[]:${node.loc.line}:${node.loc.column}` : null));
  }
  b.__c.freed = true;
  noteHeapWrite();
  return undefined;
}

/** 型 t の値を作る：初期化子 init（なければ値の初期化：0・空の文字列・空の vector） */
function* valueOf(init, t, env, rt, d, cd) {
  if (isMap(t)) return init ? copyMap((yield rv(init, env, rt, d, cd))) : makeStorage(t, 'zero');
  if (isVector(t)) {
    if (init?.initList) return (yield buildVector(init.adapterInit ?? { kind: 'list', items: init.elements }, t, env, rt, d, cd));
    if (init) return copyAggregate((yield rv(init, env, rt, d, cd)));
    return makeStorage(t, 'zero');
  }
  if (isArray(t) || isStruct(t)) {
    if (init) return init.initList ? (yield initialValue(env, t, init, rt, d, cd)) : copyAggregate((yield rv(init, env, rt, d, cd)));
    return makeStorage(t, 'zero');
  }
  if (isStringType(t)) return init ? convert((yield rv(init, env, rt, d, cd)), decay(init.ctype), t, init.loc) : new CppString();
  return init ? convert((yield rv(init, env, rt, d, cd)), decay(init.ctype), t, init.loc) : zeroOf(t);
}

/** vector の値を作る（ADR-009 の追記 5c。check.js の vectorInit） */
function* buildVector(vi, vt, env, rt, d, cd) {
  const v = makeStorage(vt, 'zero');
  switch (vi.kind) {
    case 'empty':
      if (vi.cmpArg) attachComparator(v, (yield rv(vi.cmpArg, env, rt, d, cd)));   // pq(cmp)：比べ方のラムダ式を持つ（ADR-037）
      break;
    case 'list':
      if (vi.compare) {   // 自分で書いた比べ方の set：要素をすべて作ってから、端（end()）を手がかりに順に入れる（libstdc++ の _M_insert_range_unique。ADR-036）
        const xs = [];
        for (const e of vi.items) xs.push((yield valueOf(e, vt.of, env, rt, d, cd)));
        const lt = userLess(vi.compare, vt, rt, d, cd, vi.items[0]?.loc ?? vt.loc, v);
        // g++ 13 は、文字列リテラルだけの { } を const char* の範囲として渡す（set(first, last) → _M_emplace_unique。端を手がかりにしない）
        const literals = isStringType(vt.of) && vi.items.length > 0 && vi.items.every(e => e.isString);
        for (const x of xs) setInsertUser(v, vt, x, lt, rt, !literals);
        break;
      }
      for (const e of vi.items) {
        const x = yield valueOf(e, vt.of, env, rt, d, cd);
        if (vt.adapter === 'set') setInsert(v, x, vt, e.loc); else v.push(x);   // set<int> s = {3, 1, 3}：順に入れる（ADR-034）
      }
      break;
    case 'range': {   // set<int> s(v.begin(), v.end())・priority_queue<int> pq(v.begin() + 1, v.end())（ADR-034。イテレーターの範囲は ADR-038）
      const first = yield rv(vi.first, env, rt, d, cd), last = yield rv(vi.last, env, rt, d, cd);
      const n = iterDistance(last, first, vi.first.loc);
      if (n < 0) throw new CRuntimeError('out-of-bounds', '範囲の始めが終わりより後ろにあります', vi.first.loc, 'function requires a valid iterator range [first, last).');
      const src = first.base.slice(iterIndex(first), iterIndex(first) + n);   // deque は先頭の動かない番号から数える（ADR-043）
      const lt = vi.compare ? userLess(vi.compare, vt, rt, d, cd, vi.first.loc, v) : null;   // 自分で書いた比べ方（ADR-036）
      for (const x of src) {
        const c = copyValue(x);
        if (vt.adapter !== 'set') v.push(c);
        else if (lt) setInsertUser(v, vt, c, lt, rt, true);
        else setInsert(v, c, vt, vi.first.loc);
      }
      if (vt.adapter === 'priority_queue') makeHeap(0, v.length, lt ? userHeapOps(v, vt, lt, rt) : heapOps(v, elemLess(vt, vi.first.loc)));   // libstdc++ のコンストラクタは make_heap
      break;
    }
    case 'copy': return copyAggregate((yield rv(vi.from, env, rt, d, cd)));
    case 'count': {
      const n = Number((yield rv(vi.count, env, rt, d, cd)));
      if (n < 0 || n > 1 << 20) throw new CRuntimeError('uncaught', `vector の要素の数（${n}）が正しくありません`, vi.count.loc, "terminate called after throwing an instance of 'std::length_error'").cpp('std::length_error', 'cannot create std::vector larger than max_size()');
      if (vi.elemCtor) {   // vector<C> v(n)：要素ごとに引数のないコンストラクタを呼ぶ（ADR-047）
        for (let i = 0; i < n; i++) { v.push(makeStorage(vt.of, 'zero')); noteHeapWrite(); yield constructElem(v, i, vt.of, vi.elemCtor, vi.count.loc, env, rt, d, cd); }
        break;
      }
      const fill = yield valueOf(vi.fill, vt.of, env, rt, d, cd);
      for (let i = 0; i < n; i++) v.push(isContainer(fill) ? copyAggregate(fill) : isCppString(fill) ? fill.copy() : fill);
      break;
    }
  }
  return v;
}

/** vector のメソッド（ADR-009 の追記 5c）。place：front・back・at を左辺に書いたとき、その要素の場所を受け取る */
function* vectorCall(node, env, rt, d, cd, place = null) {
  const name = node.vectorMethod;
  const obj = node.callee.object;
  const vt = obj.ctype;
  const v = obj.lvalue ? locate((yield addrOf(obj, env, rt, d, cd)), vt, obj.loc).get() : (yield rv(obj, env, rt, d, cd));
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  const es = Math.max(vt.of.size, 1);
  const elemPtr = (i) => elemPtrOf(v, i, vt.of);   // deque は先頭の動かない番号から数える（ADR-043）
  const elemAt = (p) => (place ? (place(p), undefined) : locate(p, vt.of, node.loc).get());
  const kind = vt.deque ? 'deque' : 'vector';
  const arg = (i) => valueOf(node.arguments[i], vt.of, env, rt, d, cd);
  const ed = classDtor(vt.of) || ownsDtor(vt.of);   // 要素を壊すときに呼ぶものがある（ADR-046・ADR-047）
  const argIn = (i) => elemArg(node.arguments[i], vt.of, env, rt, d, cd);
  switch (name) {
    case 'size': return BigInt(v.length);
    case 'empty': return v.length === 0;
    case 'push_back': {
      const x = (yield argIn(0));
      const old = ed ? [...v] : null;
      const re = vecChange(v, v.length, v.length + 1, node.emplace ? 'emplace_back' : 'push_back');
      v.push(x);
      noteHeapWrite();
      if (x?.th && v.__c.name) { rt.threads.rename(x.th, `${v.__c.name}[${v.length - 1}]`); x.state = x.th.name.replace(/ \(.*\)$/, ''); }   // vector<thread>（ADR-048）：見出しに要素の名前
      if (x?.s?.task && v.__c.name) rt.threads.rename(x.s.task, `${v.__c.name}[${v.length - 1}]`);   // vector<future<int>>（段階 2）
      if (re && ed) yield relocateOld(old, vt.of, rt, d, cd);   // 新しい要素を作ってから、古い要素を壊す（ADR-047）
      return undefined;
    }
    case 'pop_back': {
      if (!v.length) throw new CRuntimeError('out-of-bounds', `空の ${kind} に pop_back しようとしました`, node.loc, `pop_back() called on empty std::${kind}`);
      vecChange(v, v.length - 1, v.length - 1, 'pop_back');
      const x = v.pop();
      noteHeapWrite();
      if (ed) yield destroyDetached(x, vt.of, rt, d, cd);   // ADR-046・ADR-047
      return undefined;
    }
    case 'push_front': {   // deque（ADR-043）：すべてのイテレーターが使えなくなる。参照は同じ要素を指したまま
      const x = (yield argIn(0));
      dqInvalidate(v, -Infinity, Infinity, node.emplace ? 'emplace_front' : 'push_front');
      dqShift(v, -1);
      v.unshift(x);
      noteHeapWrite();
      return undefined;
    }
    case 'pop_front':
      if (!v.length) throw new CRuntimeError('out-of-bounds', '空の deque に pop_front しようとしました', node.loc, 'pop_front() called on empty std::deque');
      dqInvalidate(v, dqLo(v), dqLo(v) + 1, 'pop_front');
      dqShift(v, 1);
      {
        const x = v.shift();
        noteHeapWrite();
        if (ed) yield destroyDetached(x, vt.of, rt, d, cd);   // ADR-047
      }
      return undefined;
    case 'clear': {
      vecChange(v, 0, 0, 'clear');
      const old = v.splice(0);
      noteHeapWrite();
      if (ed) for (const x of old) yield destroyDetached(x, vt.of, rt, d, cd);   // ADR-046・ADR-047：前から壊す（libstdc++ の _Destroy）
      return undefined;
    }
    case 'front': case 'back':
      if (!v.length) throw new CRuntimeError('out-of-bounds', `空の ${kind} の ${name} を使おうとしました`, node.loc, `${name}() called on empty std::${kind}`);
      return elemAt(elemPtr(name === 'front' ? 0 : v.length - 1));
    case 'at': {
      const i = Number((yield rv(node.arguments[0], env, rt, d, cd)));
      if (i >= v.length || i < 0) throw cppThrowOutOfRange(vt.deque ? `deque::_M_range_check: __n (which is ${i})>= this->size() (which is ${v.length})` : `vector::_M_range_check: __n (which is ${i}) >= this->size() (which is ${v.length})`, node.loc);
      return elemAt(elemPtr(i));
    }
    case 'resize': {
      const n = Number((yield rv(node.arguments[0], env, rt, d, cd)));
      const given = !!node.arguments[1];
      const fill = given ? (yield arg(1)) : (yield valueOf(null, vt.of, env, rt, d, cd));
      const len = v.length;
      const old = ed && n > len ? [...v] : null;
      const re = n !== len ? vecChange(v, Math.min(n, len), n, 'resize') : false;
      if (len > n) {   // 減らす：後ろの要素を前から壊す（ADR-046・ADR-047）
        const gone = v.splice(n);
        noteHeapWrite();
        if (ed) for (const x of gone) yield destroyDetached(x, vt.of, rt, d, cd);
        return undefined;
      }
      for (let i = len; i < n; i++) {
        if (!given && node.elemCtor) { v.push(makeStorage(vt.of, 'zero')); noteHeapWrite(); yield constructElem(v, i, vt.of, node.elemCtor, node.loc, env, rt, d, cd); }   // 引数のないコンストラクタ（ADR-047）
        else v.push(isContainer(fill) ? copyAggregate(fill) : isCppString(fill) ? fill.copy() : fill);
      }
      noteHeapWrite();
      if (re && ed) yield relocateOld(old, vt.of, rt, d, cd);   // 新しい要素を作ってから、古い要素を壊す（ADR-047）
      else if (given && n > len && !vt.deque) yield destroyDetached(copyValue(fill), vt.of, rt, d, cd);   // 容量に収まる：本物が作った一時的な写し（_M_fill_insert の _Temporary_value）
      return undefined;
    }
    case 'erase': case 'insert': return (yield vectorEdit(node, v, vt, env, rt, d, cd));   // v.erase(it)・v.insert(it, x)（ADR-038）
    case 'reserve': {   // ADR-038
      const old = ed ? [...v] : null;
      if (vecReserve(v, Number((yield rv(node.arguments[0], env, rt, d, cd))), 'reserve') && ed) yield relocateOld(old, vt.of, rt, d, cd);   // ADR-047
      noteHeapWrite();
      return undefined;
    }
    case 'capacity': return BigInt(vecCapacity(v));
    case 'begin': case 'cbegin': return makeIter(v, 0, vt.of);   // イテレーター（ADR-038）：ポインタと同じ値（画面の矢印）
    case 'end': case 'cend': return makeIter(v, v.length, vt.of);
  }
  throw new CRuntimeError('unsupported', `vector のメソッド ${name} は、まだ対応していません`, node.loc, `std::vector::${name} is not supported yet`);
}

/**
 * v.erase(it)・v.erase(first, last)・v.insert(it, x)・v.insert(it, n, x)（ADR-038）：位置のイテレーターがこの vector のもので
 * 使えるかを確かめ、要素を動かす。その位置から後ろを指すイテレーターは使えなくなる（足して容量を超えれば、すべて）。
 * 戻り値は、消した所・入れた所を指す新しいイテレーター
 */
function* vectorEdit(node, v, vt, env, rt, d, cd) {
  const name = node.vectorMethod;
  const pos = yield rv(node.arguments[0], env, rt, d, cd);
  const foreign = (p) => new CRuntimeError('pointer', `別の vector のイテレーターで ${name} しようとしました（${name} には、この vector の begin() などから取ったイテレーターを渡します）`, node.loc,
    `attempt to ${name === 'erase' ? 'erase from' : 'insert into'} container with an iterator from a different container.`);
  checkIter(pos, node.loc, name === 'erase' ? 'erase' : 'insert');
  if (pos.base !== v) throw foreign(pos);
  const i = iterIndex(pos);
  if (name === 'erase') {
    let j = i + 1;
    if (node.arguments.length === 2) {
      const last = yield rv(node.arguments[1], env, rt, d, cd);
      checkIter(last, node.loc, 'erase');
      if (last.base !== v) throw foreign(last);
      j = iterIndex(last);
      if (j < i) throw new CRuntimeError('out-of-bounds', 'erase の範囲の始めが終わりより後ろにあります', node.loc, 'function requires a valid iterator range [first, last).');
    } else if (i === v.length) {
      throw new CRuntimeError('out-of-bounds', 'end() の位置を erase しようとしました（end() は最後の要素の次の位置で、消す要素はありません）', node.loc,
        'attempt to erase from container with a past-the-end iterator.');
    }
    const orig = [...v];
    const front = vt.deque ? dequeErase(v, i, j) === 'front' : false;
    if (!vt.deque && j > i) vecChange(v, i, v.length - (j - i), 'erase');
    v.splice(i, j - i);
    noteHeapWrite();
    if (j > i && (classDtor(vt.of) || ownsDtor(vt.of))) yield eraseLoss(orig, i, j, vt.of, front, rt, d, cd);   // ADR-046・ADR-047
    return makeIter(v, i, vt.of);
  }
  const n = node.arguments.length === 3 ? Number(numeric((yield rv(node.arguments[1], env, rt, d, cd)))) : 1;
  const xNode = node.arguments[node.arguments.length - 1];
  const x = yield elemArg(xNode, vt.of, env, rt, d, cd);
  const ed = classDtor(vt.of) || ownsDtor(vt.of);
  const len = v.length, old = ed ? [...v] : null;
  let re = false;
  if (vt.deque) {   // deque（ADR-043）：すべてのイテレーターが使えなくなる。先頭の側に足すか後ろの側に足すかは libstdc++ と同じ
    dqInvalidate(v, -Infinity, Infinity, 'insert');
    // insert(begin()) は push_front、途中は前にある要素の数が半分より少なければ先頭の側（_M_insert_aux・_M_fill_insert）
    if (i === 0 || (i !== v.length && i < Math.floor(v.length / 2))) dqShift(v, -n);
  } else if (n > 0) re = vecChange(v, i, v.length + n, 'insert');
  v.splice(i, 0, ...Array.from({ length: n }, () => copyValue(x)));
  noteHeapWrite();
  if (ed && n > 0) {   // ADR-047：本物が壊すもの
    const fillForm = node.arguments.length === 3;
    if (re) yield relocateOld(old, vt.of, rt, d, cd);   // 領域を取り直した：古い要素
    else if (vt.deque ? i > 0 && i < len : fillForm || (i < len && xNode.lvalue)) {
      // 途中に入れる：本物が作った一時的な写し（vector は _Temporary_value、deque は _M_insert_aux の __x_copy）。1 つ入れるなら移したあと
      yield destroyDetached(fillForm ? copyValue(x) : movedRest(x, vt.of), vt.of, rt, d, cd);
    }
  }
  return makeIter(v, i, vt.of);
}

/**
 * deque の erase で [i, j) を消す前に呼ぶ（ADR-043）。-D_GLIBCXX_DEBUG と同じく、先頭から・最後までを消すなら消した要素の
 * イテレーターだけ、途中ならすべてを使えなくする。先頭の側を詰めるか後ろの側を詰めるかは libstdc++ の _M_erase と同じ
 * （先頭の側を詰めると、先頭の動かない番号が進む）
 */
function dequeErase(v, i, j) {
  if (j === i) return null;
  const lo = dqLo(v), n = v.length, k = j - i;
  if (j - i === 1 ? (i === 0 || i === n - 1) : (i === 0 || j === n)) dqInvalidate(v, lo + i, j === n ? Infinity : lo + j, 'erase');   // 後ろまで消すなら end() も（pop_back と同じ）
  else dqInvalidate(v, -Infinity, Infinity, 'erase');
  if (i === 0 && j === n) return 'back';   // すべてを消す：clear と同じ（前から壊す）
  if (k === 1 ? i < (n >> 1) : i <= Math.floor((n - k) / 2)) { dqShift(v, k); return 'front'; }   // 先頭の側を詰めた（先頭の [0, k) を壊す。ADR-047）
  return 'back';
}

/**
 * 構造化束縛の宣言（auto [a, b] = p;・auto &[a, b] = p;・const auto &[a, b] = f();。ADR-035）。
 * 初期化子を求めてから名前を作る（宣言の行の途中で名前を見せない）。auto & なら初期化子のオブジェクトの部分を指す参照、
 * auto なら部分の写し。一時的な値を const auto & で受け取ったときは、隠れた箱に写して、その部分を指す
 */
function* bindingDeclaration(decl, env, rt, d, cd) {
  const et = decl.elemType;
  let p;
  if (decl.init.lvalue) p = yield addrOf(decl.init, env, rt, d, cd);
  else {
    const v = yield rv(decl.init, env, rt, d, cd);
    const boxType = array(et, 1);
    const box = makeStorage(boxType, 'zero', rt.alloc.meta(boxType, 'stack', null));
    if (isStruct(et) || isArray(et)) assignAggregate(box[0], v); else box[0] = v;
    p = makePtr(box, 0, et);
  }
  decl.bindParts.forEach((part, j) => {
    const mp = part.field ? movePtr(p, part.field.offset, part.type) : movePtr(p, part.index * Math.max(part.type.size, 1), part.type);
    const b = decl.bindings[j], vname = decl.bindNames[j].name;
    declareVar(env, vname, b.type, rt, 'uninit');
    if (isRef(b.type)) { env.bindings.set(vname, { __type__: 'CRef', ptr: mp, to: part.type }); return; }
    const v = load(mp, part.type, decl.bindNames[j].loc);
    if (isArray(part.type) || isStruct(part.type) || isVector(part.type) || isMap(part.type)) assignAggregate(env.bindings.get(vname), v);
    else env.bindings.set(vname, isCppString(v) ? v.copy() : v);
  });
  yield destroyTemps(rt, d, cd);
}

/** priority_queue・set の要素の比べ方（less・greater。数・文字・文字列・pair。ADR-034）：a が先なら真 */
function elemLess(t, loc) {
  const x = t.of;
  const lt = isPair(x) ? (a, b) => pairCompare('<', a, b, x, loc) : (a, b) => keyCompare(a, b) < 0;
  return t.cmp === 'greater' ? (a, b) => lt(b, a) : lt;
}

/** stdsort.js のヒープの手順に渡す、並び v の操作（比べ方は利用者の関数でないので、途中は見せない。ADR-034） */
function heapOps(v, lt) {
  const val = (x) => (typeof x === 'number' ? v[x] : x.v);
  return {
    less: (a, b) => lt(val(a), val(b)),
    take: (i) => ({ v: v[i] }),
    put: (i, t) => { v[i] = t.v; },
    move: (f, t) => { v[t] = v[f]; },
  };
}

/** set に x を入れる（比べ方の順の位置。同じ値がもうあれば入れない）。入れたら真 */
function setInsert(v, x, t, loc) {
  if (t.unordered) {   // unordered_set（ADR-040）：ハッシュ表の位置（libstdc++ と同じ。バケツを増やすときは並びを入れ直す）
    if (v.some(y => keyCompare(y, x) === 0)) return false;
    v.splice(htInsertIndex(v, v, (y) => y, x, t.of), 0, x);
    return true;
  }
  if (t.multi) {   // multiset（ADR-042）
    const i = multiInsertIndex(v, x, t, loc);
    v.splice(i, 0, x);
    spliceIds(v, i, 0, 1);
    return true;
  }
  const lt = elemLess(t, loc);
  let lo = 0, hi = v.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (lt(v[mid], x)) lo = mid + 1; else hi = mid; }
  if (lo < v.length && !lt(x, v[lo])) return false;
  v.splice(lo, 0, x);
  return true;
}

/** multiset に x を入れる位置：同じ値の後ろ（_M_insert_equal は、同じ値なら右へ進む。ADR-042） */
function multiInsertIndex(v, x, t, loc) {
  const lt = elemLess(t, loc);
  let lo = 0, hi = v.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (!lt(x, v[mid])) lo = mid + 1; else hi = mid; }
  return lo;
}

/** set・multiset の中の x と同じ値の範囲 [lo, hi)（multiset の erase・count。ADR-042） */
function setRange(v, x, t, loc) {
  const lt = elemLess(t, loc);
  let lo = 0, hi = v.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (lt(v[mid], x)) lo = mid + 1; else hi = mid; }
  let end = lo;
  hi = v.length;
  while (end < hi) { const mid = (end + hi) >> 1; if (!lt(x, v[mid])) end = mid + 1; else hi = mid; }
  return [lo, end];
}

/** set の中の x の位置（なければ -1） */
function setFind(v, x, t, loc) {
  if (t.unordered) return v.findIndex(y => keyCompare(y, x) === 0);   // unordered_set（ADR-040）：等しいもの
  const lt = elemLess(t, loc);
  let lo = 0, hi = v.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (lt(v[mid], x)) lo = mid + 1; else hi = mid; }
  return lo < v.length && !lt(x, v[lo]) ? lo : -1;
}

/**
 * 自分で書いた比べ方（ADR-036。要素の型の operator<・operator>、比べ方の型の operator()）を呼ぶ関数 (a, b) => 真偽。
 * a・b は比べる値の場所（ポインタ）。真なら a が先。ライブラリの手順（stdsort.js・rbtree.js）から呼ばれるので、sort と同じく
 * 入れ子の駆動役で最後まで動かす（ADR-016）。比べ方の型の operator() の this は、ライブラリが持つ比べ方のオブジェクト
 */
function userLess(info, t, rt, d, cd, loc, v) {
  const et = t.of;
  if (info.kind === 'closure' && !v.__cmp) throw new CRuntimeError('internal', '比べ方のラムダ式がありません', loc, 'internal error: missing lambda comparison');
  const fn = rt.functions.get(info.key);
  let self = null;
  if (info.kind === 'functor') {
    const box = makeStorage(array(t.cmp, 1), 'zero', rt.alloc.meta(array(t.cmp, 1), 'stack', null));
    self = makePtr(box, 0, info.owner);
  }
  const arg = (p, pt) => {
    if (isRef(pt)) return { __type__: 'CRef', ptr: p, to: et };
    const v = load(p, et, loc);
    return isStruct(pt) || isStringType(pt) ? copyValue(v) : convert(v, et, pt, loc);
  };
  function* call(a, b) {
    // site 'library'：ライブラリの中から呼んだ比べ方（gdb は戻るとライブラリの中へ戻り、呼んだ行の途中では止まらない。ADR-044）
    const r = info.kind === 'closure' ? yield callClosure(v.__cmp, [arg(a, info.params[0]), arg(b, info.params[1])], rt, d, cd, loc, null, 'library')   // pq(cmp) のラムダ式（ADR-037）
      : info.kind === 'operator' && info.owner
        ? yield callFunction(fn, [arg(b, info.params[0])], rt, d, cd, loc, { discarded: false }, movePtr(a, 0, info.owner), 'library')   // a.operator<(b)
        : yield callFunction(fn, [arg(a, info.params[0]), arg(b, info.params[1])], rt, d, cd, loc, { discarded: false }, self, 'library');
    return truthy(r, loc);
  }
  return (a, b) => drive(call(a, b));
}

/**
 * 値 x を入れた箱（ライブラリの中の一時的な値。比べ方の参照の引数が指す）の場所。
 * name：渡した引数の変数の名前（s.insert(b) の b）。比べ方の中で値を入れていないメンバーを読んだときの説明が b.y になる（ADR-044 の追記）
 */
function boxPlace(x, et, rt, name = null) {
  const bt = array(et, 1);
  const box = makeStorage(bt, 'zero', rt.alloc.meta(bt, 'stack', name));
  if (name) box.__c.keyBox = true;   // 説明の名前に [0] を付けない（memory.js の descend）
  if (isStruct(et)) assignAggregate(box[0], x); else box[0] = copyValue(x);
  return makePtr(box, 0, et);
}

/** 引数の式の変数の名前（b・p.k）。名前で書いていない式は null（ADR-044 の追記） */
function argName(a) {
  if (a?.type === 'Identifier') return a.name;
  if (a?.type === 'MemberExpression' && !a.computed && !a.arrow && a.property?.type === 'Identifier') {
    const o = argName(a.object);
    return o && `${o}.${a.property.name}`;
  }
  return null;
}

/**
 * 自分で書いた比べ方の priority_queue のヒープの操作（ADR-036）：sort と同じく、取り出した値は動かした元を空にする
 * （libstdc++ の std::move。比べ方の関数の中で止まると、途中のヒープの配列が本物と同じに見える）
 */
function userHeapOps(v, t, lt, rt) {
  const et = t.of, es = Math.max(et.size, 1), agg = isStruct(et);
  const write = (i, x) => { noteHeapWrite(); if (agg) assignAggregate(v[i], x); else v[i] = copyValue(x); };
  const vacate = (i) => { noteHeapWrite(); v[i] = movedFrom(v[i]); };
  const place = (x) => (typeof x === 'number' ? makePtr(v, x * es, et) : (x.p ??= boxPlace(x.v, et, rt)));
  return {
    less: (a, b) => lt(place(a), place(b)),
    take: (i) => { const x = { v: copyValue(v[i]) }; vacate(i); return x; },
    put: (i, x) => write(i, x.v),
    move: (f, to) => { write(to, v[f]); vacate(f); },
  };
}

/** 自分で書いた比べ方の set の木（なければ今の並びから、比べ方を呼ばずに右端へ足して作る） */
function setTree(v) {
  if (v.__rb) return v.__rb;
  const tree = attachTree(v, newTree());
  v.forEach((x, i) => insertAndRebalance(tree, false, { val: x, idx: i }, rightmost(tree)));
  return tree;
}

/** 木の中順を、画面に見せる要素の並びにする（節の idx を付け直す） */
function setSync(v, tree) {
  const ns = inorder(tree);
  v.length = 0;
  ns.forEach((n, i) => { n.idx = i; v.push(n.val); });
  if (v.__ids) ensureIds(v, ns.map(n => (n.id ??= { __type__: 'CNodeId' })));   // multiset のイテレーターは木の節の印で要素を見分ける（ADR-042）
  noteHeapWrite();
}

/**
 * 自分で書いた比べ方の set に x を入れる（ADR-036。bits/stl_tree.h の _M_get_insert_unique_pos と _M_insert_。
 * atEnd：end() を手がかりに入れる（{ } と範囲から作るとき。_M_get_insert_hint_unique_pos）。同じ値がもうあれば入れない
 */
function setInsertUser(v, t, x, lt, rt, atEnd, kname = null) {   // 入れたら入れた節（setSync のあとの idx が並びの位置）、入れなければ false
  const tree = setTree(v), et = t.of, es = Math.max(et.size, 1);
  const at = (n) => makePtr(v, n.idx * es, et);
  const k = boxPlace(x, et, rt, kname);
  let p;
  if (t.multi) {   // multiset（ADR-042）：_M_get_insert_equal_pos（同じ値なら右へ）。end() の手がかりは _M_get_insert_hint_equal_pos
    pos: {
      if (atEnd && v.length > 0) {
        const r = rightmost(tree);
        if (!lt(k, at(r))) { p = r; break pos; }
      }
      let n = tree.root, y = null;
      while (n) { y = n; n = lt(k, at(n)) ? n.left : n.right; }
      p = y;
    }
    const insertLeft = p === null || lt(k, at(p));
    const node = { val: x, idx: -1 };
    insertAndRebalance(tree, insertLeft, node, p);
    setSync(v, tree);
    return node;
  }
  pos: {
    if (atEnd && v.length > 0) {
      const r = rightmost(tree);
      if (lt(at(r), k)) { p = r; break pos; }
    }
    let n = tree.root, y = null, comp = true;
    while (n) { y = n; comp = lt(k, at(n)); n = comp ? n.left : n.right; }
    let j = y;
    if (comp) {
      if (j === leftmost(tree)) { p = y; break pos; }
      j = prev(j);
    }
    if (lt(at(j), k)) { p = y; break pos; }
    return false;   // 同じ値がある
  }
  const insertLeft = p === null || lt(k, at(p));
  insertAndRebalance(tree, insertLeft, { val: x, idx: -1 }, p);
  setSync(v, tree);
  return true;
}

/** 自分で書いた比べ方の set の erase(x)（equal_range で範囲を探して外す。消した数を返す。ADR-036） */
function setEraseUser(v, t, x, lt, rt, kname = null) {
  const tree = setTree(v);
  const [first, last] = equalRangeUser(v, t, x, lt, rt, kname);
  const before = v.length;
  if (first === leftmost(tree) && last === null) attachTree(v, newTree());   // _M_erase_aux：全部なら clear()
  else for (let z = first; z !== last;) { const nz = next(z); eraseAndRebalance(tree, z); z = nz; }
  setSync(v, v.__rb);
  return BigInt(before - v.length);
}

/** 自分で書いた比べ方の set・multiset の equal_range（bits/stl_tree.h のとおりに比べ方を呼ぶ）：[最初の節, 終わりの節（null は end()）] */
function equalRangeUser(v, t, x, lt, rt, kname = null) {
  const tree = setTree(v), et = t.of, es = Math.max(et.size, 1);
  const at = (n) => makePtr(v, n.idx * es, et);
  const k = boxPlace(x, et, rt, kname);
  let n = tree.root, y = null, first = null, last = null, found = false;
  while (n) {
    if (lt(at(n), k)) n = n.right;
    else if (lt(k, at(n))) { y = n; n = n.left; }
    else {
      let xu = n.right, yu = y;
      y = n; n = n.left;
      // pair(_M_lower_bound(…), _M_upper_bound(…))：g++ は引数を右から評価する（ADR-003）
      while (xu) { if (lt(k, at(xu))) { yu = xu; xu = xu.left; } else xu = xu.right; }
      last = yu;
      let lo = y;
      while (n) { if (!lt(at(n), k)) { lo = n; n = n.left; } else n = n.right; }
      first = lo;
      found = true;
      break;
    }
  }
  if (!found) first = last = y;
  return [first, last];
}

/** 自分で書いた比べ方の set の count(x)（find：_M_lower_bound のあと、もう 1 度比べる。ADR-036） */
function setCountUser(v, t, x, lt, rt, kname = null) {
  if (t.multi) {   // multiset（ADR-042）：equal_range の範囲の数（_Rb_tree::count）
    const [first, last] = equalRangeUser(v, t, x, lt, rt, kname);
    let c = 0n;
    for (let z = first; z !== last; z = next(z)) c++;
    return c;
  }
  const tree = setTree(v), et = t.of, es = Math.max(et.size, 1);
  const at = (n) => makePtr(v, n.idx * es, et);
  const k = boxPlace(x, et, rt, kname);
  let n = tree.root, j = null;
  while (n) { if (!lt(at(n), k)) { j = n; n = n.left; } else n = n.right; }
  return j === null || lt(k, at(j)) ? 0n : 1n;
}

/**
 * queue・stack・priority_queue・set のメソッド（ADR-034）。place：q.front()・s.top() を左辺に書いたとき、その要素の場所を受け取る。
 * priority_queue の push・pop は libstdc++ と同じく push_heap・pop_heap（stdsort.js）で並べ替える（画面にはヒープの配列の順で見える）
 */
function* adapterCall(node, env, rt, d, cd, place = null) {
  const name = node.adapterMethod;
  const obj = node.callee.object;
  const t = obj.ctype, A = t.adapter;
  const v = obj.lvalue ? locate((yield addrOf(obj, env, rt, d, cd)), t, obj.loc).get() : (yield rv(obj, env, rt, d, cd));
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name: node.emplace ? 'emplace' : name, params: [] }));
  const es = Math.max(t.of.size, 1);
  const elemAt = (i) => { const p = makePtr(v, i * es, t.of); return place ? (place(p), undefined) : locate(p, t.of, node.loc).get(); };
  // 空の queue・stack・priority_queue の pop・front・back・top は未定義動作（本物は結果が決まらない）
  const empty = () => new CRuntimeError('out-of-bounds', `空の ${A} の ${name} を使おうとしました（使う前に empty() で確かめます）`, node.loc, `${name}() called on empty std::${A}`);
  // 自分で書いた比べ方（ADR-036）：本物と同じ順に呼ぶ。priority_queue のヒープの手順・set の木の手順に渡す
  const lt = node.userCompare ? userLess(node.userCompare, t, rt, d, cd, node.loc, v) : null;
  // multiset：同じ値が並ぶので、イテレーターは要素ごとの印で見分ける（自分で書いた比べ方なら木の節。ADR-042）
  if (t.multi && !v.__ids) {
    if (lt) ensureIds(v, inorder(setTree(v)).map(n => (n.id ??= { __type__: 'CNodeId' }))); else ensureIds(v);
    noteHeapWrite();   // 印を付けたのも書き換え（記録の写しを作り直す）
  }
  const pqOps = () => (lt ? userHeapOps(v, t, lt, rt) : heapOps(v, elemLess(t, node.loc)));
  switch (name) {
    case 'size': return BigInt(v.length);
    case 'empty': return v.length === 0;
    case 'push': {
      const x = yield valueOf(node.arguments[0], t.of, env, rt, d, cd);
      v.push(x);
      if (A === 'priority_queue') { const ops = pqOps(); pushHeap(0, v.length - 1, 0, ops.take(v.length - 1), ops); }   // std::push_heap
      noteHeapWrite();
      return undefined;
    }
    case 'pop': {
      if (!v.length) throw empty();
      let x;
      if (A === 'queue') x = v.shift();
      else {
        if (A === 'priority_queue' && v.length > 1) { const ops = pqOps(); popHeap(0, v.length - 1, v.length - 1, ops); }   // std::pop_heap
        x = v.pop();
      }
      noteHeapWrite();
      if (A !== 'priority_queue' && (classDtor(t.of) || ownsDtor(t.of))) yield destroyDetached(x, t.of, rt, d, cd);   // queue・stack（中は deque。ADR-047）
      return undefined;
    }
    case 'front': case 'back': case 'top':
      if (!v.length) throw empty();
      return elemAt(name === 'front' || A === 'priority_queue' ? 0 : v.length - 1);   // priority_queue の top は先頭（const。静的な検査が書き換えを止める）
    case 'insert': {
      const x = yield valueOf(node.arguments[0], t.of, env, rt, d, cd);
      if (t.multi) {   // multiset（ADR-042）：入れた要素のイテレーターを返す
        if (lt) return makeNodeIter(v, setInsertUser(v, t, x, lt, rt, false, argName(node.arguments[0])).idx);
        const i = multiInsertIndex(v, x, t, node.loc);
        v.splice(i, 0, x);
        spliceIds(v, i, 0, 1);
        noteHeapWrite();
        return makeNodeIter(v, i);
      }
      if (lt) setInsertUser(v, t, x, lt, rt, false, argName(node.arguments[0]));
      else if (setInsert(v, x, t, node.loc)) noteHeapWrite();
      return undefined;
    }
    case 'erase': case 'count': {
      const x = yield valueOf(node.arguments[0], t.of, env, rt, d, cd);
      if (lt) return name === 'erase' ? setEraseUser(v, t, x, lt, rt, argName(node.arguments[0])) : setCountUser(v, t, x, lt, rt, argName(node.arguments[0]));
      if (t.multi) {   // multiset（ADR-042）：同じ値をすべて消す・数える
        const [lo, hi] = setRange(v, x, t, node.loc);
        if (name === 'erase' && hi > lo) { v.splice(lo, hi - lo); spliceIds(v, lo, hi - lo); noteHeapWrite(); }
        return BigInt(hi - lo);
      }
      const i = setFind(v, x, t, node.loc);
      if (name === 'erase' && i >= 0) { v.splice(i, 1); noteHeapWrite(); }
      return i >= 0 ? 1n : 0n;
    }
    case 'clear': spliceIds(v, 0, v.length); v.length = 0; if (v.__rb) v.__rb = newTree(); noteHeapWrite(); return undefined;
    // ハッシュ表（unordered_set。ADR-040）
    case 'bucket_count': return BigInt(htBucketCount(v));
    case 'load_factor': return v.length / htBucketCount(v);
    case 'reserve': case 'rehash': {
      const n = Number((yield valueOf(node.arguments[0], T.ulong, env, rt, d, cd)));
      htRehash(v, v, (y) => y, t.of, name === 'reserve' ? Math.ceil(n) : n);
      noteHeapWrite();
      return undefined;
    }
    // set のイテレーター（ADR-038）
    case 'begin': case 'cbegin': return makeNodeIter(v, 0);
    case 'end': case 'cend': return makeNodeIter(v, v.length);
    case 'find': case 'lower_bound': case 'upper_bound': {
      const x = yield valueOf(node.arguments[0], t.of, env, rt, d, cd);
      return makeNodeIter(v, lt ? setBoundUser(v, t, x, lt, rt, name, argName(node.arguments[0])) : setBound(v, x, t, name, node.loc));
    }
    case 'eraseIter': {
      const it = yield rv(node.arguments[0], env, rt, d, cd);
      if (v.__rb) {   // 自分で書いた比べ方の set：木から外す（比べ方は呼ばない。libstdc++ の erase(iterator) と同じ）
        const k = nodeEraseCheck(v, it, node.loc);
        const tree = setTree(v);
        eraseAndRebalance(tree, inorder(tree)[k]);
        setSync(v, tree);
        noteHeapWrite();
        return makeNodeIter(v, k);
      }
      return eraseNode(v, v, it, node.loc);
    }
  }
  throw new CRuntimeError('unsupported', `${A} のメソッド ${name} は、まだ対応していません`, node.loc, `std::${A}::${name} is not supported yet`);
}

/** set の find・lower_bound・upper_bound（数・文字列・pair の less・greater。比べ方は利用者に見えない）：要素の番号（なければ要素の数） */
function setBound(v, x, t, name, loc) {
  if (t.unordered) { const i = setFind(v, x, t, loc); return i < 0 ? v.length : i; }   // unordered_set の find（ADR-040）
  const lt = elemLess(t, loc);
  let lo = 0, hi = v.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (name === 'upper_bound' ? !lt(x, v[mid]) : lt(v[mid], x)) lo = mid + 1; else hi = mid; }
  if (name === 'find' && (lo === v.length || lt(x, v[lo]))) return v.length;
  return lo;
}

/**
 * 自分で書いた比べ方の set の find・lower_bound・upper_bound（ADR-038）：libstdc++ と同じ木の手順で比べ方を呼ぶ
 * （_M_lower_bound・_M_upper_bound。find は _M_lower_bound のあと、もう 1 度比べる）
 */
function setBoundUser(v, t, x, lt, rt, name, kname = null) {
  const tree = setTree(v), et = t.of, es = Math.max(et.size, 1);
  const at = (n) => makePtr(v, n.idx * es, et);
  const k = boxPlace(x, et, rt, kname);
  let n = tree.root, j = null;
  if (name === 'upper_bound') while (n) { if (lt(k, at(n))) { j = n; n = n.left; } else n = n.right; }
  else while (n) { if (!lt(at(n), k)) { j = n; n = n.left; } else n = n.right; }
  if (j === null || (name === 'find' && lt(k, at(j)))) return v.length;
  return j.idx;
}

/** map・set の erase(it) の前：使えるか・このコンテナのものか・end() でないか。要素の番号を返す */
function nodeEraseCheck(cont, it, loc) {
  if (it.cont !== cont) {
    throw new CRuntimeError('pointer', '別のコンテナのイテレーターで erase しようとしました（erase には、このコンテナの begin()・find() などから取ったイテレーターを渡します）', loc,
      'attempt to erase from container with an iterator from a different container.');
  }
  const k = nodeIndex(it, loc, 'erase');
  if (k === (isCppMap(cont) ? cont.items : cont).length) {
    throw new CRuntimeError('out-of-bounds', 'end() の位置を erase しようとしました（end() は最後の要素の次の位置で、消す要素はありません）', loc,
      'attempt to erase from container with a past-the-end iterator.');
  }
  return k;
}

/** map・set の erase(it)（ADR-038）：指す要素を外し、次の要素のイテレーターを返す（ほかの要素を指すイテレーターはそのまま使える） */
function eraseNode(cont, items, it, loc) {
  const k = nodeEraseCheck(cont, it, loc);
  items.splice(k, 1);
  spliceIds(items, k, 1);   // multiset（ADR-042）
  noteHeapWrite();
  return makeNodeIter(cont, k);
}

/** 範囲の要素を並べ替える・逆にする（sort・reverse。ADR-009 の追記 5c）。要素の箱の中身を入れ替える */
function* rangeOp(node, env, rt, d, cd) {
  const name = node.callee.cppFunc;
  const vals = [];
  for (const a of node.arguments) vals.push((yield rv(a, env, rt, d, cd)));   // 左から（3 つ目は比べ方の関数）
  const [x, y, cmp] = vals;
  const elem = node.elemType;
  let holder, from, to;
  if (isRandomIter(decay(node.arguments[0].ctype))) {   // イテレーターの範囲（ADR-038）：使えるか・同じコンテナか・順が正しいか
    const n = iterDistance(y, x, node.loc);
    if (n < 0) throw new CRuntimeError('out-of-bounds', `${name} の範囲の始めが終わりより後ろにあります`, node.loc, 'function requires a valid iterator range [first, last).');
  }
  if (isCppString(x?.base)) return stringRange(name, x, y, node);   // sort(s.begin(), s.end())・reverse（ADR-038）
  {
    if (x === null || y === null || x.base !== y.base) throw new CRuntimeError('pointer', `${name} の 2 つのポインタが、同じ配列を指していません`, node.loc, 'invalid iterator range');
    const es = Math.max(elem.size, 1);
    holder = x.base;
    from = x.offset / es - dqLo(holder); to = y.offset / es - dqLo(holder);   // deque は先頭の動かない番号から（ADR-043）
    if (to < from || to > holder.length) throw new CRuntimeError('out-of-bounds', `${name} の範囲が配列の外に出ています`, node.loc, 'invalid iterator range');
  }
  const items = holder.slice(from, to);
  if (items.some(v => v === UNINIT)) throw uninitError(null, node.loc);
  if (node.compare) return sortWithComparator(node, holder, from, to, cmp, rt, d, cd);
  if (name === 'reverse') items.reverse();
  else {
    const key = (v) => (isCppString(v) ? v.bytes : numeric(v));
    if (isPair(elem)) items.sort((a, b) => (pairCompare('<', a, b, elem, node.loc) ? -1 : pairCompare('<', b, a, elem, node.loc) ? 1 : 0));   // ADR-033
    else items.sort((a, b) => {
      const p = key(a), q = key(b);
      if (Array.isArray(p)) {
        for (let i = 0; i < Math.min(p.length, q.length); i++) if (p[i] !== q[i]) return p[i] - q[i];
        return p.length - q.length;
      }
      return p < q ? -1 : p > q ? 1 : 0;
    });
  }
  items.forEach((v, i) => { holder[from + i] = v; });
  noteHeapWrite();
  return undefined;
}

/** 文字列の範囲の sort・reverse（ADR-038）：文字のバイト（char は符号付き）の順に並べる */
function stringRange(name, x, y, node) {
  const s = x.base, from = x.offset, to = y.offset;
  const part = s.bytes.slice(from, to);
  if (name === 'reverse') part.reverse();
  else part.sort((a, b) => ((a << 24) >> 24) - ((b << 24) >> 24));
  part.forEach((c, i) => { s.bytes[from + i] = c; });
  noteHeapWrite();
  return undefined;
}

/**
 * sort(first, last, 比べ方の関数)（Phase 6b。ADR-010 の追記）：libstdc++ の std::sort と同じ順に比べ方の関数を呼び、
 * 同じ時期に要素を動かす（stdsort.js）。動かした元の std::string は空になる（libstdc++ と同じ。比べ方の関数の中で止まると、
 * vector のその位置は "" に見える）。参照の引数は、要素か、ライブラリが取り出した値（val。一時的な箱）を指す
 */
function sortWithComparator(node, holder, from, to, cmp, rt, d, cd) {
  const elem = node.elemType;
  const size = Math.max(elem.size, 1);
  const c = node.compare;
  const closure = c.kind === 'closure' ? cmp : null;
  // operator<（比べ方の関数を渡さない sort。Phase 7c）・関数・関数へのポインタ
  const fn = closure ? null : rt.functions.get(c.kind === 'operator' || c.kind === 'functor' ? c.key : fnTarget(cmp, node.loc).key);
  // 関数オブジェクト（ADR-014）：operator() の this。const の operator() だけを受け付けるので、コピーでなく渡したオブジェクトを指す
  const functorThis = c.kind === 'functor' ? makePtr(cmp, 0, c.owner) : null;
  const agg = isStruct(elem);
  const read = (i) => holder[from + i];
  const write = (i, v) => { noteHeapWrite(); if (agg) assignAggregate(holder[from + i], v); else holder[from + i] = copyValue(v); };
  const vacate = (i) => { noteHeapWrite(); holder[from + i] = movedFrom(holder[from + i]); };
  // 比べ方の関数に渡す値：位置（要素）か、取り出した値
  const arg = (x, p) => {
    if (isRef(p)) {
      if (typeof x === 'number') return { __type__: 'CRef', ptr: elemPtrOf(holder, from + x, elem), to: elem };
      if (!x.box) {   // ライブラリの中の一時的な値（val）：参照が指す箱を 1 つ作る
        const boxType = array(elem, 1);
        x.box = makeStorage(boxType, 'zero', rt.alloc.meta(boxType, 'stack', null));
        if (agg) assignAggregate(x.box[0], x.v); else x.box[0] = x.v;
      }
      return { __type__: 'CRef', ptr: makePtr(x.box, 0, elem), to: elem };
    }
    const v = typeof x === 'number' ? read(x) : x.v;
    return isStruct(p) || isStringType(p) ? copyValue(v) : convert(v, elem, p, node.loc);
  };
  // 比べる値の場所（メンバーの operator< の this）
  const place = (x) => (typeof x === 'number' ? elemPtrOf(holder, from + x, elem) : arg(x, ref(elem)).ptr);
  // 比べ方の関数を呼ぶ（stdsort.js から呼ばれるので、入れ子の駆動役で最後まで動かす。ADR-016）
  function* less(a, b) {
    if (c.kind === 'operator' && c.owner) {   // a.operator<(b)
      const r = yield callFunction(fn, [arg(b, c.params[0])], rt, d, cd, node.loc, { discarded: false }, makePtr(place(a).base, place(a).offset, c.owner));
      return truthy(r, node.loc);
    }
    const args = [arg(a, c.params[0]), arg(b, c.params[1])];
    const r = closure ? (yield callClosure(closure, args, rt, d, cd, node.loc)) : (yield callFunction(fn, args, rt, d, cd, node.loc, { discarded: false }, functorThis));
    return truthy(r, node.loc);
  }
  stdSort(to - from, {
    less: (a, b) => drive(less(a, b)),
    swap: (i, j) => { const t = copyValue(read(i)); write(i, read(j)); write(j, t); },
    take: (i) => { const t = { v: copyValue(read(i)) }; vacate(i); return t; },
    put: (i, t) => write(i, t.v),
    move: (f, t) => { write(t, read(f)); vacate(f); },
    outside: () => {
      throw new CRuntimeError('out-of-bounds', 'sort の比べ方の関数が「より小さい」の形になっていないため、並べ替えが範囲の外まで進みました（等しいときは false を返します。<= でなく < を使います）',
        node.loc, 'std::sort comparison function is not a strict weak ordering (read outside of the range)');
    },
  });
  return undefined;
}

/** std::move で動かしたあとの元の値：std::string は空、構造体は中の std::string が空（数・ポインタはそのまま） */
function movedFrom(v) {
  if (isCppString(v)) return new CppString([]);
  if (v?.__type__ === 'CStruct') {
    for (const k of Object.keys(v.fields)) v.fields[k] = movedFrom(v.fields[k]);
    return v;
  }
  return v;
}

/** map のキーを比べる（数・文字・文字列・pair。pair は first、等しければ second の順。ADR-044） */
function keyCompare(a, b) {
  if (a?.__type__ === 'CStruct') {
    const ks = Object.keys(a.fields);
    for (const k of ks) { const c = keyCompare(a.fields[k], b.fields[k]); if (c !== 0) return c; }
    return 0;
  }
  if (isCppString(a)) {
    for (let i = 0; i < Math.min(a.bytes.length, b.bytes.length); i++) if (a.bytes[i] !== b.bytes[i]) return a.bytes[i] - b.bytes[i];
    return a.bytes.length - b.bytes.length;
  }
  const x = numeric(a), y = numeric(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

// ── 構造体のキーの map（ADR-044）：set（ADR-036）と同じ赤黒木を要素の並び（items）に付け、bits/stl_tree.h・stl_map.h の
//    とおりに比べ方（キーの型の operator<）を呼ぶ ──

/** 構造体のキーの map の木（なければ今の並びから、比べ方を呼ばずに右端へ足して作る） */
function mapTree(m) {
  if (m.items.__rb) return m.items.__rb;
  const tree = attachTree(m.items, newTree());
  m.items.forEach((x, i) => insertAndRebalance(tree, false, { val: x, idx: i }, rightmost(tree)));
  return tree;
}

/** 木の中順を、画面に見せる要素の並びにする（節の idx を付け直す） */
function mapSync(m, tree) {
  const ns = inorder(tree);
  m.items.length = 0;
  ns.forEach((n, i) => { n.idx = i; m.items.push(n.val); });
  noteHeapWrite();
}

/** 構造体のキーの map の木の操作。lt は比べ方（場所を 2 つ受け取る）。k はキーを入れた箱の場所 */
function mapOps(m, mt, lt) {
  const tree = mapTree(m), K = mt.key, ps = mt.pair.size, fo = mt.pair.fields[0].offset;
  const at = (n) => makePtr(m, n.idx * ps + fo, K);
  // _M_lower_bound・_M_upper_bound（null は end()）
  const lower = (k) => { let n = tree.root, y = null; while (n) { if (!lt(at(n), k)) { y = n; n = n.left; } else n = n.right; } return y; };
  const upper = (k) => { let n = tree.root, y = null; while (n) { if (lt(k, at(n))) { y = n; n = n.left; } else n = n.right; } return y; };
  // _M_get_insert_unique_pos：{ x, p }（x は libstdc++ の __x が 0 でないか。p は親。null は header）か、同じキーなら { eq: 節 }
  const uniquePos = (k) => {
    let n = tree.root, y = null, comp = true;
    while (n) { y = n; comp = lt(k, at(n)); n = comp ? n.left : n.right; }
    let j = y;
    if (comp) {
      if (j === leftmost(tree)) return { x: false, p: y };
      j = prev(j);
    }
    if (lt(at(j), k)) return { x: false, p: y };
    return { eq: j };
  };
  // _M_get_insert_hint_unique_pos（pos は手がかりの節。null は end()）
  const hintPos = (pos, k) => {
    if (pos === null) {
      if (m.items.length > 0 && lt(at(rightmost(tree)), k)) return { x: false, p: rightmost(tree) };
      return uniquePos(k);
    }
    if (lt(k, at(pos))) {
      if (pos === leftmost(tree)) return { x: true, p: pos };
      const before = prev(pos);
      if (lt(at(before), k)) return before.right === null ? { x: false, p: before } : { x: true, p: pos };
      return uniquePos(k);
    }
    if (lt(at(pos), k)) {
      if (pos === rightmost(tree)) return { x: false, p: pos };
      const after = next(pos);
      if (lt(k, at(after))) return pos.right === null ? { x: false, p: pos } : { x: true, p: after };
      return uniquePos(k);
    }
    return { eq: pos };
  };
  // _M_insert_node：左に付けるか（x が 0 でない・header の下・新しいキーが親より小さい）
  const insertAt = (r, k, pair) => {
    const insertLeft = r.x || r.p === null || lt(k, at(r.p));
    const node = { val: pair, idx: -1 };
    insertAndRebalance(tree, insertLeft, node, r.p);
    mapSync(m, tree);
    return node;
  };
  // equal_range（set の equalRangeUser と同じ手順）：[最初の節, 終わりの節（null は end()）]
  const equalRange = (k) => {
    let n = tree.root, y = null;
    while (n) {
      if (lt(at(n), k)) n = n.right;
      else if (lt(k, at(n))) { y = n; n = n.left; }
      else {
        let xu = n.right, yu = y;
        y = n; n = n.left;
        while (xu) { if (lt(k, at(xu))) { yu = xu; xu = xu.left; } else xu = xu.right; }   // g++ は引数を右から評価する（ADR-003）
        let lo = y;
        while (n) { if (!lt(at(n), k)) { lo = n; n = n.left; } else n = n.right; }
        return [lo, yu];
      }
    }
    return [y, y];
  };
  return { tree, at, lower, upper, hintPos, insertAt, equalRange };
}

/** 構造体のキーの map の m[k]（insert）・at・count：lower_bound のあと、もう 1 度比べる。なければ手がかりの位置に足す（stl_map.h の operator[]） */
function* mapSlotUser(m, mt, kv, insert, lt, rt, kname = null) {
  const o = mapOps(m, mt, lt);
  const k = boxPlace(kv, mt.key, rt, kname);
  let n = o.lower(k);
  if (n === null || lt(k, o.at(n))) {
    if (!insert) return null;
    const pair = makeStorage(mt.pair, 'zero');
    pair.fields.first = copyValue(kv);
    pair.fields.second = yield valueOf(null, mt.val, null, null, 0, 0);
    const kz = boxPlace(kv, mt.key, rt, kname);   // _M_emplace_hint_unique：作った節のキー（引数の写し）で比べる
    const r = o.hintPos(n, kz);
    n = r.eq ?? o.insertAt(r, kz, pair);
    noteHeapWrite();
  }
  return makePtr(m, n.idx * mt.pair.size + mt.pair.fields[1].offset, mt.val);
}

/** 構造体のキーの map のメソッド（find・lower_bound・upper_bound・count・erase・at。ADR-044） */
function* mapCallUser(name, m, mt, kv, lt, rt, loc, place, kname = null) {
  const o = mapOps(m, mt, lt);
  const k = boxPlace(kv, mt.key, rt, kname);
  const iterOf = (n) => makeNodeIter(m, n === null ? m.items.length : n.idx);
  switch (name) {
    case 'find': { const j = o.lower(k); return iterOf(j === null || lt(k, o.at(j)) ? null : j); }
    case 'lower_bound': return iterOf(o.lower(k));
    case 'upper_bound': return iterOf(o.upper(k));
    case 'count': { const j = o.lower(k); return j === null || lt(k, o.at(j)) ? 0n : 1n; }
    case 'at': {
      const j = o.lower(k);
      if (j === null || lt(k, o.at(j))) throw cppThrowOutOfRange('map::at', loc);
      const p = makePtr(m, j.idx * mt.pair.size + mt.pair.fields[1].offset, mt.val);
      return place ? (place(p), undefined) : locate(p, mt.val, loc).get();
    }
    case 'erase': {   // _Rb_tree::erase(key)：equal_range の範囲を外す（全部なら clear()）
      const [first, last] = o.equalRange(k);
      const before = m.items.length;
      if (first === leftmost(o.tree) && last === null) { attachTree(m.items, newTree()); m.items.length = 0; noteHeapWrite(); }
      else { for (let z = first; z !== last;) { const nz = next(z); eraseAndRebalance(o.tree, z); z = nz; } mapSync(m, o.tree); }
      return BigInt(before - m.items.length);
    }
  }
  throw new CRuntimeError('unsupported', `map のメソッド ${name} は、まだ対応していません`, loc, `std::map::${name} is not supported yet`);
}

/**
 * map の、キー k の要素の値の場所（m[k]。ADR-009 の追記 5c）。insert が真なら、なければキーの順の位置に足す（値は 0・空）。
 * なければ null（at・count）
 */
function* mapSlot(m, mt, k, insert, loc) {
  let lo = 0, hi = m.items.length;
  let found;
  if (mt.unordered) {   // unordered_map（ADR-040）：等しいキーの要素
    lo = m.items.findIndex(p => keyCompare(p.fields.first, k) === 0);
    found = lo >= 0;
  } else {
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keyCompare(m.items[mid].fields.first, k) < 0) lo = mid + 1; else hi = mid;
    }
    found = lo < m.items.length && keyCompare(m.items[lo].fields.first, k) === 0;
  }
  if (!found) {
    if (!insert) return null;
    const pair = makeStorage(mt.pair, 'zero');
    pair.fields.first = copyValue(k);
    pair.fields.second = yield valueOf(null, mt.val, null, null, 0, 0);
    if (mt.unordered) lo = htInsertIndex(m, m.items, (p) => p.fields.first, k, mt.key);   // ハッシュ表の位置（ADR-040）
    m.items.splice(lo, 0, pair);
    noteHeapWrite();
  }
  const second = mt.pair.fields[1];
  return makePtr(m, lo * mt.pair.size + second.offset, mt.val);
}

/**
 * unordered_map・unordered_set の c = { … }（libstdc++ の operator=(initializer_list)。ADR-040）：{ } の値をすべて作ってから、
 * 中身を空にし、{ } の要素の数に足りないバケツの数なら増やし（減らさない）、1 つずつ入れる（同じキーは最初のものが残る）
 */
function* hashListAssign(node, env, rt, d, cd) {
  const lt = node.left.ctype;
  const c = locate((yield addrOf(node.left, env, rt, d, cd)), lt, node.loc).get();
  const items = (node.right.mapInit ?? node.right.vecInit).items;
  if (isMap(lt)) {
    const kv = [];
    for (const e of items) kv.push([(yield valueOf(e.elements[0], lt.key, env, rt, d, cd)), (yield valueOf(e.elements[1], lt.val, env, rt, d, cd))]);
    htPrepareAssign(c, c.items, (p) => p.fields.first, lt.key, items.length);
    for (const [k, v] of kv) {
      const before = c.items.length;
      const slot = yield mapSlot(c, lt, k, true, node.loc);
      if (c.items.length > before) store(slot, lt.val, v, node.loc);
    }
  } else {
    const xs = [];
    for (const e of items) xs.push((yield valueOf(e, lt.of, env, rt, d, cd)));
    htPrepareAssign(c, c, (y) => y, lt.of, items.length);
    for (const x of xs) setInsert(c, x, lt, node.loc);
  }
  noteHeapWrite();
  return c;
}

/** map の値を作る */
function* buildMap(mi, mt, env, rt, d, cd) {
  if (mi.kind === 'copy') return copyMap((yield rv(mi.from, env, rt, d, cd)));
  const m = makeStorage(mt, 'zero');
  if (mi.kind === 'list' && mi.compare) {   // 構造体のキー（ADR-044）：{ } の要素をすべて作ってから、end() を手がかりに 1 つずつ入れる（_M_insert_range_unique）
    const lt = userLess(mi.compare, { of: mt.key }, rt, d, cd, mi.items[0].loc, null);
    const kv = [];
    for (const e of mi.items) kv.push([(yield valueOf(e.elements[0], mt.key, env, rt, d, cd)), (yield valueOf(e.elements[1], mt.val, env, rt, d, cd))]);
    for (const [k, v] of kv) {
      const o = mapOps(m, mt, lt);
      const kz = boxPlace(k, mt.key, rt);
      const r = o.hintPos(null, kz);
      if (r.eq) continue;   // 同じキーは最初のものが残る
      const pair = makeStorage(mt.pair, 'zero');
      pair.fields.first = copyValue(k);
      pair.fields.second = copyValue(v);
      o.insertAt(r, kz, pair);
    }
    return m;
  }
  if (mi.kind === 'list') {
    for (const e of mi.items) {
      const k = yield valueOf(e.elements[0], mt.key, env, rt, d, cd);
      const before = m.items.length;
      const p = yield mapSlot(m, mt, k, true, e.loc);
      // 同じキーが 2 回あれば、最初のものが残る（std::map の初期化と同じ）
      if (m.items.length > before) store(p, mt.val, (yield valueOf(e.elements[1], mt.val, env, rt, d, cd)), e.loc);
    }
  }
  return m;
}

/** map のメソッド（ADR-009 の追記 5c）。place：at を左辺に書いたとき、その値の場所を受け取る */
function* mapCall(node, env, rt, d, cd, place = null) {
  const name = node.mapMethod;
  const obj = node.callee.object;
  const mt = obj.ctype;
  const m = obj.lvalue ? locate((yield addrOf(obj, env, rt, d, cd)), mt, obj.loc).get() : (yield rv(obj, env, rt, d, cd));
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  const key = () => valueOf(node.arguments[0], mt.key, env, rt, d, cd);
  if (node.userCompare) return (yield mapCallUser(name, m, mt, (yield key()), userLess(node.userCompare, { of: mt.key }, rt, d, cd, node.loc, null), rt, node.loc, place, argName(node.arguments[0])));   // 構造体のキー（ADR-044）
  // キー k で分ける境目（lower_bound：k より小さくない最初、upper_bound：k より大きい最初）
  const bound = (k, upper) => { let lo = 0, hi = m.items.length; while (lo < hi) { const mid = (lo + hi) >> 1; const c = keyCompare(m.items[mid].fields.first, k); if (upper ? c <= 0 : c < 0) lo = mid + 1; else hi = mid; } return lo; };
  switch (name) {
    // イテレーター（ADR-038）
    case 'begin': case 'cbegin': return makeNodeIter(m, 0);
    case 'end': case 'cend': return makeNodeIter(m, m.items.length);
    case 'find': {
      const k = yield key();
      if (mt.unordered) { const j = m.items.findIndex(p => keyCompare(p.fields.first, k) === 0); return makeNodeIter(m, j < 0 ? m.items.length : j); }   // ADR-040
      const j = bound(k, false);
      return makeNodeIter(m, j < m.items.length && keyCompare(m.items[j].fields.first, k) === 0 ? j : m.items.length);
    }
    // ハッシュ表（unordered_map。ADR-040）
    case 'bucket_count': return BigInt(htBucketCount(m));
    case 'load_factor': return m.items.length / htBucketCount(m);
    case 'reserve': case 'rehash': {
      const n = Number((yield valueOf(node.arguments[0], T.ulong, env, rt, d, cd)));
      htRehash(m, m.items, (p) => p.fields.first, mt.key, name === 'reserve' ? Math.ceil(n) : n);
      noteHeapWrite();
      return undefined;
    }
    case 'lower_bound': case 'upper_bound': return makeNodeIter(m, bound((yield key()), name === 'upper_bound'));
    case 'eraseIter': {
      const it = yield rv(node.arguments[0], env, rt, d, cd);
      if (m.items.__rb) {   // 構造体のキー：木から外す（比べ方は呼ばない。ADR-044）
        const k = nodeEraseCheck(m, it, node.loc);
        const tree = mapTree(m);
        eraseAndRebalance(tree, inorder(tree)[k]);
        mapSync(m, tree);
        return makeNodeIter(m, k);
      }
      return eraseNode(m, m.items, it, node.loc);
    }
    case 'size': return BigInt(m.items.length);
    case 'empty': return m.items.length === 0;
    case 'clear': m.items.length = 0; if (m.items.__rb) attachTree(m.items, newTree()); noteHeapWrite(); return undefined;
    case 'count': return (yield mapSlot(m, mt, (yield key()), false, node.loc)) ? 1n : 0n;
    case 'erase': {
      const p = yield mapSlot(m, mt, (yield key()), false, node.loc);
      if (!p) return 0n;
      m.items.splice(Math.floor(p.offset / mt.pair.size), 1);
      noteHeapWrite();
      return 1n;
    }
    case 'at': {
      const p = yield mapSlot(m, mt, (yield key()), false, node.loc);
      if (!p) throw cppThrowOutOfRange(mt.unordered ? 'unordered_map::at' : 'map::at', node.loc);
      return place ? (place(p), undefined) : locate(p, mt.val, node.loc).get();
    }
  }
  throw new CRuntimeError('unsupported', `map のメソッド ${name} は、まだ対応していません`, node.loc, `std::map::${name} is not supported yet`);
}

const NPOS = 18446744073709551615n;   // std::string::npos（size_t の最大）

const isArithType = (t) => isInteger(t) || isFloating(t);

/** out_of_range（例外はまだない。g++ は捕まえないと止まる。ADR-009 の追記 5a） */
/** at・substr の範囲の外：std::out_of_range を投げる（what() は libstdc++ と同じ。ADR-009 の追記 5c） */
const cppThrowOutOfRange = (what, loc) => libThrow('out_of_range', what, loc);
const outOfRangeError = cppThrowOutOfRange;

/**
 * std::string のメソッドの呼び出し（ADR-009 の追記 5a）。文字列の変数そのもの（値でなく）を書き換える。
 * place：s.at(i)・front・back を左辺に書いたとき、その文字の場所を受け取る
 */
function* stringCall(node, env, rt, d, cd, place = null) {
  const name = node.stringMethod;
  const obj = node.callee.object;
  // 変数そのもの（push_back などで書き換える）。値を作る式（f().size()）なら、その値
  const s = obj.lvalue ? locate((yield addrOf(obj, env, rt, d, cd)), T.string, obj.loc).get() : (yield rv(obj, env, rt, d, cd));
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  const args = [];
  for (const a of node.arguments) args.push((yield rv(a, env, rt, d, cd)));
  const len = s.bytes.length;
  const at = (i) => {
    if (i >= len) throw outOfRangeError(`basic_string::at: __n (which is ${i}) >= this->size() (which is ${len})`, node.loc);
    return makePtr(s, i, T.char);
  };
  const charAt = (p) => (place ? (place(p), undefined) : locate(p, T.char, node.loc).get());
  switch (name) {
    case 'begin': case 'cbegin': return makeIter(s, 0, T.char);   // ADR-038
    case 'end': case 'cend': return makeIter(s, len, T.char);
    case 'size': case 'length': return BigInt(len);
    case 'empty': return len === 0;
    case 'at': return charAt(at(Number(args[0])));
    case 'front': return charAt(makePtr(s, 0, T.char));
    case 'back': return charAt(makePtr(s, len - 1, T.char));
    case 'substr': {
      const pos = args.length > 0 ? Number(args[0]) : 0;
      if (pos > len) throw outOfRangeError(`basic_string::substr: __pos (which is ${pos}) > this->size() (which is ${len})`, node.loc);
      const n = args.length > 1 ? Math.min(Number(BigInt.asUintN(64, BigInt(args[1]))), len - pos) : len - pos;
      return new CppString(s.bytes.slice(pos, pos + n));
    }
    case 'find': {
      const needle = textBytes(args[0], decay(node.arguments[0].ctype), node.loc);
      const from = args.length > 1 ? Number(args[1]) : 0;
      for (let i = from; i + needle.length <= len; i++) {
        if (needle.every((c, k) => s.bytes[i + k] === c)) return BigInt(i);
      }
      return NPOS;
    }
    case 'push_back': s.bytes.push((args[0] instanceof CChar ? args[0].code : Number(args[0])) & 0xff); noteHeapWrite(); return undefined;
    case 'pop_back':
      if (len === 0) throw new CRuntimeError('out-of-bounds', '空の文字列に pop_back しようとしました', node.loc, 'pop_back() called on empty string');
      s.bytes.pop();
      noteHeapWrite();
      return undefined;
    case 'append': s.bytes.push(...textBytes(args[0], decay(node.arguments[0].ctype), node.loc)); noteHeapWrite(); return undefined;
    case 'clear': s.bytes.length = 0; noteHeapWrite(); return undefined;
    case 'c_str': {
      // 中身を入れた文字の配列（書き換えられない）。指す先は、その時点の中身の写し
      const type = array(T.char, len + 1);
      const box = makeStorage(type, 'zero', rt.alloc.meta(type, 'rodata', null));
      s.bytes.forEach((c, i) => { box[i] = new CChar((c << 24) >> 24); });
      return makePtr(box, 0, T.char);
    }
  }
  throw new CRuntimeError('unsupported', `文字列のメソッド ${name} は、まだ対応していません`, node.loc, `std::string::${name} is not supported yet`);
}

const ALGOS = new Set(['find', 'count', 'binary_search', 'lower_bound', 'upper_bound', 'max_element', 'min_element']);
const ITER_FNS = new Set(['distance', 'next', 'prev', 'advance']);

/** アルゴリズムの範囲 [first, last)：{ base（並び）, from, to（番号）}。vector・string のイテレーターか、同じ配列のポインタ（ADR-038） */
function algoRange(name, first, last, it, et, loc) {
  if (isRandomIter(it)) {
    const n = iterDistance(last, first, loc);
    if (n < 0) throw new CRuntimeError('out-of-bounds', `${name} の範囲の始めが終わりより後ろにあります`, loc, 'function requires a valid iterator range [first, last).');
    const from = iterIndex(first);
    return { base: first.base, from, to: from + n };
  }
  if (first === null || last === null || first === UNINIT || last === UNINIT || first.base !== last.base) throw new CRuntimeError('pointer', `${name} の 2 つのポインタが、同じ配列を指していません`, loc, 'invalid iterator range');
  const es = Math.max(et.size, 1), base = first.base;
  const from = first.offset / es - dqLo(base), to = last.offset / es - dqLo(base);   // deque は先頭の動かない番号から（ADR-043）
  if (to < from) throw new CRuntimeError('out-of-bounds', `${name} の範囲の始めが終わりより後ろにあります`, loc, 'function requires a valid iterator range [first, last).');
  return { base, from, to };
}

/**
 * 範囲を調べる <algorithm> の関数（ADR-038）。範囲は vector・string のイテレーターか配列のポインタ。libstdc++ と同じ答え
 * （max_element・min_element は最初の最大・最小、lower_bound・upper_bound は二分探索の境目）。lower_bound・upper_bound・
 * binary_search は、範囲が値で分かれていなければ未定義動作として止める（-D_GLIBCXX_DEBUG と同じ）
 */
function* algoCall(node, env, rt, d, cd) {
  const name = node.callee.cppFunc;
  const first = yield rv(node.arguments[0], env, rt, d, cd), last = yield rv(node.arguments[1], env, rt, d, cd);
  const val = node.arguments[2] ? (yield rv(node.arguments[2], env, rt, d, cd)) : undefined;
  const it = decay(node.arguments[0].ctype), et = node.elemType, vt = node.arguments[2] ? decay(node.arguments[2].ctype) : null;
  const { base, from, to } = algoRange(name, first, last, it, et, node.loc);
  const at = (i) => {
    const x = isCppString(base) ? new CChar((base.bytes[i] << 24) >> 24) : locate(elemPtrOf(base, i, et), et, node.loc).get();
    if (x === UNINIT) throw uninitError(null, node.loc);
    return x;
  };
  const cmp = (op, x, xt, y, yt) => (isPair(xt) && isPair(yt) ? pairCompare(op, x, y, xt, node.loc) : binaryOp(op, x, xt, y, yt, node.cmpType ?? (isArithType(xt) ? xt : null), node.loc) === 1);
  const result = (i) => (isRandomIter(it) ? makeIter(base, i, et) : elemPtrOf(base, i, et));
  const notPartitioned = () => new CRuntimeError('other', `${name} の範囲が、小さい順に並んでいません（${name} は小さい順に並べた範囲に使います。先に sort します）`, node.loc,
    'elements in iterator range [first, last) are not partitioned by the value __val.');
  const partitioned = (pred) => {   // pred が真の要素がすべて前にあるか
    let seenFalse = false;
    for (let i = from; i < to; i++) {
      if (pred(at(i))) { if (seenFalse) throw notPartitioned(); } else seenFalse = true;
    }
  };
  const lessVal = (x) => cmp('<', x, et, val, vt);   // *it < val
  const valLess = (x) => cmp('<', val, vt, x, et);   // val < *it
  switch (name) {
    case 'find': { for (let i = from; i < to; i++) if (cmp('==', at(i), et, val, vt)) return result(i); return result(to); }
    case 'count': { let c = 0; for (let i = from; i < to; i++) if (cmp('==', at(i), et, val, vt)) c++; return BigInt(c); }
    case 'max_element': case 'min_element': {
      if (from === to) return result(to);
      let k = from;
      for (let i = from + 1; i < to; i++) if (name === 'max_element' ? cmp('<', at(k), et, at(i), et) : cmp('<', at(i), et, at(k), et)) k = i;
      return result(k);
    }
    case 'lower_bound': { partitioned(lessVal); let i = from; while (i < to && lessVal(at(i))) i++; return result(i); }
    case 'upper_bound': { partitioned((x) => !valLess(x)); let i = from; while (i < to && !valLess(at(i))) i++; return result(i); }
    default: {   // binary_search
      partitioned(lessVal);
      partitioned((x) => !valLess(x));
      let i = from;
      while (i < to && lessVal(at(i))) i++;
      return i < to && !valLess(at(i));
    }
  }
}

const ALGOS2 = new Set(['find_if', 'find_if_not', 'count_if', 'all_of', 'any_of', 'none_of', 'for_each', 'transform', 'remove_if',
  'fill', 'copy', 'remove', 'unique', 'accumulate', 'iota', 'gcd', 'lcm']);

/**
 * アルゴリズムに渡した関数を呼ぶ（ADR-045）。srcs は引数ごとの { ptr }（要素などの場所）か { v, t }（ライブラリの中の値）。
 * 参照の引数はその場所を指す（値だけのものは一時的な箱に入れる）。site 'library'：ライブラリの中から呼んだ（gdb との比較。ADR-044）
 */
function* callAlgoFn(info, fv, srcs, rt, d, cd, loc) {
  const argv = srcs.map((s, i) => {
    const p = info.params[i];
    if (isRef(p)) return { __type__: 'CRef', ptr: s.ptr ?? boxPlace(s.v, s.t, rt), to: s.t };
    const v = s.ptr ? load(s.ptr, s.t, loc) : s.v;
    return isStruct(p) || isStringType(p) ? copyValue(v) : convert(v, s.t, p, loc);
  });
  switch (info.kind) {
    case 'closure': return yield callClosure(fv, argv, rt, d, cd, loc, null, 'library');
    case 'functor': return yield callFunction(rt.functions.get(info.key), argv, rt, d, cd, loc, { discarded: false }, makePtr(fv, 0, info.owner), 'library');
    case 'pointer': return yield callFunction(rt.functions.get(fnTarget(fv, loc).key), argv, rt, d, cd, loc, { discarded: false }, null, 'library');
    default: return yield callFunction(rt.functions.get(info.key), argv, rt, d, cd, loc, { discarded: false }, null, 'library');
  }
}

/**
 * 関数を渡すアルゴリズムと、組で使う書き換えるアルゴリズム・<numeric>（ADR-045）。libstdc++ と同じ順に関数を呼び、同じ順に
 * 要素を書き換える（remove・remove_if・unique は要素を std::move で動かすので、動かした元の string は空になる。本物と同じ）
 */
function* algo2Call(node, env, rt, d, cd) {
  const name = node.callee.cppFunc, loc = node.loc, A = node.arguments;
  if (name === 'gcd' || name === 'lcm') {
    const R = node.gcdType;
    const xs = [];
    for (const a of A) xs.push(BigInt(numeric(convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), R, loc))));
    const bits = BigInt(R.size * 8), max = R.signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
    const [m, n] = xs.map(x => (x < 0n ? -x : x));
    if (m > max || n > max) throw new CRuntimeError('overflow', `${name} の引数の絶対値が、${typeName(R)} に入りません（INT_MIN などの絶対値は表せません）`, loc, `the absolute value of an argument of std::${name} is not representable in '${typeName(R)}'`);
    let a = m, b = n;
    while (b !== 0n) [a, b] = [b, a % b];
    let r = a;
    if (name === 'lcm') {
      r = m === 0n || n === 0n ? 0n : (m / a) * n;
      if (r > max) throw new CRuntimeError('overflow', `lcm の結果（${r}）が、${typeName(R)} に入りません`, loc, `the result of std::lcm is not representable in '${typeName(R)}'`);
    }
    return R.size === 8 ? r : Number(r);
  }
  const first = yield rv(A[0], env, rt, d, cd), last = yield rv(A[1], env, rt, d, cd);
  const it = decay(A[0].ctype), et = node.elemType;
  const { base, from, to } = algoRange(name, first, last, it, et, loc);
  const ptrAt = (b, i, t) => (isCppString(b) ? makePtr(b, i, T.char) : elemPtrOf(b, i, t));
  const at = (i) => {
    const x = isCppString(base) ? new CChar((base.bytes[i] << 24) >> 24) : locate(elemPtrOf(base, i, et), et, loc).get();
    if (x === UNINIT) throw uninitError(null, loc);
    return x;
  };
  const result = (i) => (isRandomIter(it) ? makeIter(base, i, et) : elemPtrOf(base, i, et));
  const write = (b, i, t, v) => { store(ptrAt(b, i, t), t, isStruct(t) ? v : copyValue(v), loc); noteHeapWrite(); };
  // *dst = std::move(*src)：動かした元の string（構造体の中の string も）は空になる
  const moveAssign = (dst, src) => {
    write(base, dst, et, at(src));
    if (isStringType(et) || isStruct(et)) {
      const lv = locate(ptrAt(base, src, et), et, loc), v = lv.get(), m = movedFrom(v);
      if (m !== v) lv.set(m);
      noteHeapWrite();
    }
  };
  const cmp = (op, x, xt, y, yt) => (isPair(xt) && isPair(yt) ? pairCompare(op, x, y, xt, loc) : binaryOp(op, x, xt, y, yt, node.cmpType ?? (isArithType(xt) ? xt : null), loc) === 1);
  const info = node.callable;
  const fv = info ? (yield rv(A[{ transform: 3, accumulate: 3 }[name] ?? 2], env, rt, d, cd)) : null;
  const f = info?.kind === 'functor' ? copyValue(fv) : fv;   // 関数オブジェクトは値で渡す（ライブラリの中の写しを呼ぶ）
  const call = (srcs) => callAlgoFn(info, f, srcs, rt, d, cd, loc);
  const pred = function* (i) { return truthy((yield call([{ ptr: ptrAt(base, i, et), t: et }])), loc); };
  switch (name) {
    case 'find_if': case 'find_if_not': case 'all_of': case 'any_of': case 'none_of': {
      const want = name !== 'find_if_not' && name !== 'all_of';   // all_of は find_if_not、any_of・none_of は find_if（libstdc++）
      let i = from;
      while (i < to && (yield pred(i)) !== want) i++;
      if (name === 'find_if' || name === 'find_if_not') return result(i);
      return name === 'any_of' ? i < to : i === to;
    }
    case 'count_if': { let c = 0; for (let i = from; i < to; i++) if (yield pred(i)) c++; return BigInt(c); }
    case 'for_each': { for (let i = from; i < to; i++) yield call([{ ptr: ptrAt(base, i, et), t: et }]); return undefined; }
    case 'remove_if': case 'remove': {
      const val = name === 'remove' ? (yield rv(A[2], env, rt, d, cd)) : null, vt = name === 'remove' ? decay(A[2].ctype) : null;
      const hit = function* (i) { return name === 'remove' ? cmp('==', at(i), et, val, vt) : (yield pred(i)); };
      let k = from;
      while (k < to && !(yield hit(k))) k++;   // __find_if
      if (k === to) return result(to);
      let r = k;
      for (let j = k + 1; j < to; j++) if (!(yield hit(j))) moveAssign(r++, j);
      return result(r);
    }
    case 'unique': {
      if (from === to) return result(to);
      let k = from;   // adjacent_find
      while (k + 1 < to && !cmp('==', at(k), et, at(k + 1), et)) k++;
      if (k + 1 >= to) return result(to);
      let dst = k;
      for (let j = k + 2; j < to; j++) if (!cmp('==', at(dst), et, at(j), et)) moveAssign(++dst, j);
      return result(dst + 1);
    }
    case 'fill': {
      const v = yield rv(A[2], env, rt, d, cd), vt = decay(A[2].ctype);
      for (let i = from; i < to; i++) write(base, i, et, convert(v, vt, et, loc));
      return undefined;
    }
    case 'iota': {
      const vt = decay(A[2].ctype);
      let v = yield rv(A[2], env, rt, d, cd);
      for (let i = from; i < to; i++) {
        write(base, i, et, convert(v, vt, et, loc));
        if (isFloating(vt)) v = convert(v + 1, T.double, vt, loc);
        else { const pt = promote(vt); v = convert(arith('+', convert(v, vt, pt), pt.size === 8 ? 1n : 1, pt, loc), pt, vt, loc); }
      }
      return undefined;
    }
    case 'copy': case 'transform': {
      const out = yield rv(A[2], env, rt, d, cd), ot = decay(A[2].ctype), oe = node.outType;
      const o = algoRange(name, out, out, ot, oe, loc);
      if (name === 'copy' && o.base === base && o.from >= from && o.from < to) {
        throw new CRuntimeError('other', 'copy の書き込む先が、読む範囲の中にあります（重なる範囲の copy は結果が決まりません。後ろへずらすときは copy_backward を使います）', loc,
          'the destination of std::copy is within the source range [first, last)');
      }
      for (let i = from; i < to; i++) {
        const v = name === 'copy' ? convert(at(i), et, oe, loc) : convert((yield call([{ ptr: ptrAt(base, i, et), t: et }])), info.ret, oe, loc);
        write(o.base, o.from + i - from, oe, v);
      }
      const k = o.from + to - from;
      return isRandomIter(ot) ? makeIter(o.base, k, oe) : elemPtrOf(o.base, k, oe);
    }
    case 'accumulate': {
      const T0 = node.initType;
      let acc = yield rv(A[2], env, rt, d, cd);
      acc = convert(acc, decay(A[2].ctype), T0, loc);
      if (info) {   // __init = __binary_op(__init, *__first)：__init はライブラリの中の変数（参照の引数はそれを指す）
        const box = boxPlace(acc, T0, rt);
        for (let i = from; i < to; i++) store(box, T0, convert((yield call([{ ptr: box, t: T0 }, { ptr: ptrAt(base, i, et), t: et }])), info.ret, T0, loc), loc);
        return copyValue(load(box, T0, loc));
      }
      for (let i = from; i < to; i++) {   // __init = __init + *__first（数は 2 つの型をそろえて足し、最初の値の型に戻す）
        const s = binaryOp('+', acc, T0, at(i), et, node.sumType ?? null, loc);
        acc = node.sumType ? convert(s, node.sumType, T0, loc) : s;
      }
      return acc;
    }
  }
  throw new CRuntimeError('internal', `アルゴリズム ${name} がありません`, loc, `internal error: std::${name}`);
}

/** <iterator> の distance・next・prev・advance（ADR-038）。map・set のイテレーターは 1 つずつ動かす */
function* iterFnCall(node, env, rt, d, cd) {
  const name = node.callee.cppFunc;
  const t = decay(node.arguments[0].ctype);
  if (name === 'distance') {
    const a = yield rv(node.arguments[0], env, rt, d, cd), b = yield rv(node.arguments[1], env, rt, d, cd);
    if (isRandomIter(t)) return BigInt(iterDistance(b, a, node.loc));
    if (isPointer(t)) return binaryOp('-', b, t, a, t, null, node.loc);
    let n = 0;   // map・set：first から last まで 1 つずつ進める（last に着かなければ end() を越えて止まる）
    for (let x = a; !nodeEqual(x, b, node.loc); x = nodeStep(x, 1, node.loc)) n++;
    return BigInt(n);
  }
  const place = name === 'advance' ? (yield addrOf(node.arguments[0], env, rt, d, cd)) : null;
  const x = place ? load(place, t, node.loc) : (yield rv(node.arguments[0], env, rt, d, cd));
  let k = node.arguments[1] ? Number(numeric((yield rv(node.arguments[1], env, rt, d, cd)))) : 1;
  if (name === 'prev') k = -k;
  let r;
  if (isRandomIter(t)) r = iterMove(x, k, node.loc);
  else if (isPointer(t)) r = ptrAdd(x, k, node.loc);
  else {
    // unordered のイテレーターは前にしか進めない：後ろへ動かすのは未定義動作（-D_GLIBCXX_DEBUG は advance の中の確かめで止まる。ADR-040）
    if (t.forward && k < 0) {
      throw new CRuntimeError('out-of-bounds', `${typeName(t.cont)} のイテレーターは前にしか進めないので、${name}${name === 'prev' ? '' : ' で負の数だけ'}後ろへは動かせません（本物では結果が決まりません）`, node.loc,
        "Assertion '__n >= 0' failed.");
    }
    r = x;
    for (let i = 0; i < Math.abs(k); i++) r = nodeStep(r, Math.sign(k), node.loc);
  }
  if (place) { store(place, t, r, node.loc); return undefined; }
  return r;
}

/** getline・to_string・stoi・stod（ADR-009 の追記 5a） */
function* cppFuncCall(node, env, rt, d, cd) {
  const name = node.callee.cppFunc;
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  if (name === 'move') return (yield moveCall(node, env, rt, d, cd));   // ADR-046
  if (name === 'async') return (yield asyncCall(node, env, rt, d, cd));   // ADR-048 段階 2
  if (name === 'lock') return (yield lockAllCall(node, env, rt, d, cd));
  if (name === 'sleep_for') {   // std::this_thread::sleep_for（ADR-048）：仮の時計で眠る
    const a = node.arguments[0];
    const v = yield rv(a, env, rt, d, cd);
    yield* rt.threads.sleep(Number(v) * decay(a.ctype).ms, node.loc);
    return undefined;
  }
  if (name === 'sort' || name === 'reverse') return (yield rangeOp(node, env, rt, d, cd));
  if (ALGOS.has(name)) return (yield algoCall(node, env, rt, d, cd));   // ADR-038
  if (ALGOS2.has(name)) return (yield algo2Call(node, env, rt, d, cd));   // ADR-045
  if (ITER_FNS.has(name)) return (yield iterFnCall(node, env, rt, d, cd));
  if (name === 'max' || name === 'min') {
    const [a, b] = node.arguments;
    const x = (yield rv(a, env, rt, d, cd)), y = (yield rv(b, env, rt, d, cd));
    const t = decay(a.ctype);
    const lt = (p, q) => (isPair(t) ? pairCompare('<', p, q, t, node.loc) : binaryOp('<', p, t, q, t, isArithType(t) ? t : null, node.loc));   // pair：ADR-033
    return name === 'max' ? (lt(x, y) ? y : x) : (lt(y, x) ? y : x);   // std::max(a, b) は a < b なら b、std::min(a, b) は b < a なら b
  }
  if (name === 'swap') {
    const [a, b] = node.arguments;
    const t = a.ctype;
    const pa = (yield addrOf(a, env, rt, d, cd)), pb = (yield addrOf(b, env, rt, d, cd));
    const va = locate(pa, t, a.loc).get(), vb = locate(pb, t, b.loc).get();
    const ca = isContainer(va) ? copyAggregate(va) : va, cb = isContainer(vb) ? copyAggregate(vb) : vb;
    const marks = [va, vb].map(swapMark);
    store(pa, t, cb, node.loc);
    store(pb, t, ca, node.loc);
    marks.forEach(m => m());
    noteHeapWrite();
    return undefined;
  }
  if (name === 'getline') {   // getline(cin, s)・getline(ss, s, ',')（3 つ目は区切りの文字。ADR-052）
    const stream = yield rv(node.arguments[0], env, rt, d, cd);
    const p = yield addrOf(node.arguments[1], env, rt, d, cd);
    const delim = node.arguments[2] ? numeric((yield rv(node.arguments[2], env, rt, d, cd))) & 0xff : 10;
    if (stream.fail || stream.eof) { if (!stream.fail) { stream.fail = true; noteHeapWrite(); } return stream; }
    noteHeapWrite();   // ストリームの状態（fail・eof）と、文字列のストリームの読む位置
    const inp = readerOf(stream, rt.input);
    if (inp.peek() === -1) { stream.fail = true; stream.eof = true; return stream; }
    const bytes = [];
    while (inp.peek() !== -1 && inp.peek() !== delim) bytes.push(inp.get());
    if (inp.peek() === delim) inp.get(); else stream.eof = true;
    locate(p, T.string, node.loc).set(new CppString(bytes));
    return stream;
  }
  const a = node.arguments[0];
  const v = yield rv(a, env, rt, d, cd);
  if (name === 'to_string') {
    const t = decay(a.ctype);
    // 整数は 10 進、小数は %f（std::to_string と同じ）
    const text = isFloating(t) ? decodeBytes(streamBytesF(v, node.loc)) : String(isCharType(t) ? numeric(v) : v === true ? 1 : v === false ? 0 : v);
    return new CppString([...new TextEncoder().encode(text)]);
  }
  // stoi・stod：先頭の空白を飛ばし、読める所まで読む。数が 1 つもなければ invalid_argument（例外はまだない。止める）
  const text = decodeBytes(textBytes(v, decay(a.ctype), node.loc)).replace(/^\s+/, '');
  const m = name === 'stoi' ? text.match(/^[+-]?\d+/) : text.match(/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/);
  if (!m) throw libThrow('invalid_argument', name, node.loc);   // 数として読めない
  if (name === 'stoi') {
    const n = Number(m[0]);
    if (n > 2147483647 || n < -2147483648) throw libThrow('out_of_range', 'stoi', node.loc);
    return n;
  }
  return Number(m[0]);
}

/**
 * 範囲 for（ADR-009 の追記 5a）。配列・std::string の要素を順に、ループの変数に入れて（参照なら結び付けて）本体を実行する。
 * 各回の変数への代入を LoopBinding として記録する（「人」のステップが各回で止まる。JavaVisualizer の拡張 for と同じ）
 */
function* forOf(node, env, rt, d, cd) {
  const t = node.right.ctype;
  let elemAt, count;
  // ループの変数のスコープは 1 つ。各回の記録の中で次の値に入れ替える（記録の始まりでは前の回の値が見える。gdb と同じ）
  const lenv = new CScope(env, 'block');
  let user = null;   // begin()・end() を書いたクラス（ADR-039）
  if (node.rangeBegin) {
    user = yield userRange(node, env, lenv, rt, d, cd);
  } else if (isStringType(t)) {
    const tok = rt.recorder.enter(node.right, env, d, cd);
    const s = node.right.lvalue ? locate((yield addrOf(node.right, env, rt, d, cd)), T.string, node.right.loc).get() : (yield rv(node.right, env, rt, d, cd));
    rt.recorder.exit(tok, s);
    count = () => s.bytes.length;
    elemAt = (i) => makePtr(s, i, T.char);
  } else {
    let p;
    let obj;
    const tok = rt.recorder.enter(node.right, env, d, cd);
    if ((isVector(t) || isMap(t)) && !node.right.lvalue) { obj = (yield rv(node.right, env, rt, d, cd)); p = makePtr(obj, 0, t); }
    else {
      p = yield addrOf(node.right, env, rt, d, cd);
      obj = locate(p, t, node.right.loc).get();
    }
    rt.recorder.exit(tok, obj);
    count = () => (isVector(t) ? obj.length : isMap(t) ? obj.items.length : t.length);
    // vector の要素は vector の中身（obj）の中。フィールドの vector（for (… : titles)）の p はオブジェクトの中を指すので、p から数えない（ADR-025 で見つけた）
    elemAt = isMap(t) ? (i) => makePtr(obj, i * t.pair.size, t.pair)
      : isVector(t) ? (i) => elemPtrOf(obj, i, t.of)
        : (i) => movePtr(p, i * Math.max(t.of.size, 1), t.of);
  }
  const vt = node.varType, elem = node.elemType, name = node.left.name;
  const binding = { type: 'LoopBinding', loc: node.left.loc, end: node.left.end, range: node.left.range };
  // 各回の前と最後に「次の要素があるか」を調べる（C の for の条件に当たる。範囲の式の所。gdb も for の行に戻って調べる）
  const check = { type: 'RangeCheck', loc: node.right.loc, end: node.right.end, range: node.right.range };
  try {
    const target = isRef(vt) ? vt.to : vt;
    // i 番目の要素の値（見せる値と、変数に置く値）
    const bindingAt = (p) => {
      // 参照は要素を読まない（int a[2]; for (auto &c : a) c = 1; は、値を入れていない要素に代入するだけ。台帳 XR-070）。読むのは本体で c を使う所
      if (isRef(vt) && sameTypeOrConst(vt, elem)) return { shown: locate(p, elem, node.left.loc).get(), bound: { __type__: 'CRef', ptr: p, to: vt.to } };
      const shown = convert(load(p, elem, node.left.loc), elem, target, node.left.loc);
      if (!isRef(vt)) return { shown, bound: shown };
      const boxType = array(target, 1);   // const の参照で型が違う：写した値の一時的な箱
      const box = makeStorage(boxType, 'zero', rt.alloc.meta(boxType, 'stack', null));
      box[0] = shown;
      return { shown, bound: { __type__: 'CRef', ptr: makePtr(box, 0, target), to: target } };
    };
    const setVar = (vname, type, bound) => {
      if (!lenv.bindings.has(vname)) declareVar(lenv, vname, type, rt, 'uninit');
      const to = isRef(type) ? type.to : type;
      if (!isRef(type) && (isArray(to) || isStruct(to) || isVector(to) || isMap(to))) assignAggregate(lenv.bindings.get(vname), bound);
      else lenv.bindings.set(vname, bound);
    };
    // 構造化束縛（for (auto &[k, v] : m)。ADR-029）：要素の中の場所を名前ごとに。auto & なら参照、auto なら写し
    const parts = node.bindParts;
    const bindAll = (p) => {
      const shown = load(p, elem, node.left.loc);
      const set = () => parts.forEach((part, j) => {
        const mp = part.field ? movePtr(p, part.field.offset, part.type) : movePtr(p, part.index * Math.max(part.type.size, 1), part.type);
        const b = node.bindings[j];
        setVar(node.bindNames[j].name, b.type, isRef(b.type) ? { __type__: 'CRef', ptr: mp, to: part.type } : load(mp, part.type, node.bindNames[j].loc));
      });
      return { shown, set };
    };
    for (let i = 0; ; i++) {
      if (user) {
        // begin()・end() のクラス：for の行で ++__begin（2 回目から）と __begin != __end を評価する（operator++・operator!= を呼ぶ）。
        // 調べる記録はその間にまたがる（gdb も、本体の後に for の行に戻ってから operator++ に入る）
        if (!(yield userRangeCheck(node, check, i, lenv, rt, d, cd))) break;
      } else if (!rt.recorder.record(check, lenv, d, cd, () => i < count())) break;
      const p = user ? (yield user.at()) : elemAt(i);
      if (parts) {
        const { shown, set } = bindAll(p);
        rt.recorder.record(binding, lenv, d, cd, () => { set(); return shown; });
      } else {
        const { shown, bound } = bindingAt(p);
        rt.recorder.record(binding, lenv, d, cd, () => { setVar(name, vt, bound); return shown; });
        if (isOwningSmart(vt) && isPtr(bound)) { bound.base.__c.useCount++; noteHeapWrite(); }   // for (auto s : v)：shared_ptr を写す（ADR-046）
      }
      const r = yield evaluate(node.body, lenv, rt, d, cd);
      if (!parts && isStruct(vt) && classDtor(vt)) yield destroy(makePtr(lenv.bindings.get(name), 0, vt), vt, rt, d, cd);   // for (C x : v)：回の終わりに写しを壊す（ADR-047）
      else if (!parts && ownsDtor(vt)) yield releaseValue(lenv.bindings.get(name), vt, rt, d, cd, null, node.left.loc);   // 回の終わりに写しを手放す（shared_ptr。ADR-046）・壊す（vector<C>。ADR-047）
      if (r instanceof BreakSignal) break;
      if (isSignal(r) && !(r instanceof ContinueSignal)) return r;
      // map：次の要素へ進む所（for の行の初め。gdb はそこで、for の行で宣言したループの変数を見せない）では、変数を見せない。
      // 次の回の LoopBinding で結び付け直す
      // 構造化束縛の名前は消さない（gdb は for の行に戻った所でも、前の回の名前を見せる。ADR-029）
      if (isMap(t) && !parts) lenv.bindings.delete(name);
    }
  } finally {
    killScope(lenv);
  }
  return undefined;
}
/**
 * begin()・end() を書いたクラスの範囲 for（ADR-039）。C++ の決まりどおり、auto &&__range = 範囲; auto __begin = __range.begin();
 * auto __end = __range.end(); と読む。隠れた変数は lenv.hidden に置く（変数のビューには出さない。gdb も __for_begin などを見せない）。
 * begin()・end()・operator!=・operator++・operator* は、利用者の関数としてフレームを作って呼ぶ
 */
function* userRange(node, env, lenv, rt, d, cd) {
  const t = node.right.ctype;
  const hidden = (lenv.hidden = new Map());
  const tok = rt.recorder.enter(node.right, env, d, cd);
  let rp;
  if (node.right.lvalue) rp = yield addrOf(node.right, env, rt, d, cd);
  else rp = makePtr((yield rv(node.right, env, rt, d, cd)), 0, t);   // 一時的なオブジェクト：ループの終わりまで残す
  rt.recorder.exit(tok, locate(rp, t, node.right.loc).get());
  hidden.set('range', rp);
  // 値を入れる箱（クラスの値は、返したオブジェクトそのものを置き場にする）
  const place = (v, type) => {
    if (isStruct(type)) return makePtr(v, 0, type);
    const boxType = array(type, 1);
    const box = makeStorage(boxType, 'zero', rt.alloc.meta(boxType, 'stack', null));
    box[0] = v;
    return makePtr(box, 0, type);
  };
  hidden.set('begin', place((yield rv(node.rangeBegin, lenv, rt, d, cd)), node.rangeBegin.ctype));
  hidden.set('end', place((yield rv(node.rangeEnd, lenv, rt, d, cd)), node.rangeEnd.ctype));
  const deref = node.rangeDeref;
  return {
    // *__begin の場所（参照・ポインタの先なら、その場所。値を返す operator* なら、写した値の箱）
    *at() {
      if (deref.lvalue) return yield addrOf(deref, lenv, rt, d, cd);
      return place((yield rv(deref, lenv, rt, d, cd)), deref.ctype);
    },
  };
}

/** 範囲 for（begin()・end() のクラス）の各回の初めの調べ：2 回目からは ++__begin、それから __begin != __end（ADR-039） */
function* userRangeCheck(node, check, i, lenv, rt, d, cd) {
  const tok = rt.recorder.enter(check, lenv, d, cd);
  let more;
  try {
    if (i > 0) (yield rv(node.rangeInc, lenv, rt, d, cd));
    more = truthy((yield rv(node.rangeCond, lenv, rt, d, cd)));
  } catch (e) {
    if (e instanceof ExitSignal || e instanceof CppThrow) rt.recorder.exit(tok, undefined);
    throw e;
  }
  rt.recorder.exit(tok, more);
  return more;
}

/** 範囲 for の隠れた変数の場所（いちばん近い範囲 for のもの） */
function rangeTemp(node, env) {
  for (let e = env; e; e = e.parent) if (e.hidden?.has(node.slot)) return e.hidden.get(node.slot);
  throw new Error(`範囲 for の隠れた変数 ${node.slot} がない`);
}

const sameTypeOrConst = (vt, elem) => vt.to === elem || typeName(vt.to) === typeName(elem);

// ── クラス（ADR-009 の追記 5b） ──

const isParam = (fn, name) => fn.params.some(p => p.name === name);

/**
 * 移したあとの元の値（ADR-019）：libstdc++ の string・vector・map は空になる。クラスは、暗黙のムーブコンストラクタがあれば
 * （デストラクタ・写すコンストラクタ・代入の演算子を書いていなければ）フィールドごとに移し、なければ写すので変わらない
 */
function moveFrom(v, t) {
  if (isStringType(t)) { if (isCppString(v)) v.bytes.length = 0; }
  else if (isVector(t)) { if (Array.isArray(v)) v.length = 0; }
  else if (isMap(t)) { if (isCppMap(v)) v.items.length = 0; }
  else if (isArray(t)) { if (Array.isArray(v)) for (const x of v) moveFrom(x, t.of); }
  else if (isStruct(t) && v?.fields) {
    for (const f of t.fields) {
      if (!implicitMove(f.owner ?? t)) continue;
      if (isSmart(f.type)) v.fields[f.name] = null;   // スマートポインタのフィールドは空になる（ADR-047）
      else moveFrom(v.fields[f.name], f.type);
    }
  }
}
/**
 * 写すコンストラクタを書いたクラスの値を写す（ADR-020）。node（左辺値）の指すオブジェクトを、新しい箱へ写す。
 * move：return で移す（ADR-019）。写したあと、暗黙のムーブのある部分の元を空にする
 */
function* copyOf(node, st, env, rt, d, cd, move = false) {
  const box = makeStorage(st, 'zero', rt.alloc.meta(st, 'stack', null));
  yield copyInto(box, node, st, env, rt, d, cd, move);
  return box;
}
function* copyInto(box, node, st, env, rt, d, cd, move = false) {
  const tok = rt.recorder.enter(node, env, d, cd);
  const p = yield addrOf(node, env, rt, d, cd);
  const src = locate(p, st, node.loc).get();
  rt.recorder.exit(tok, src);
  assignAggregate(box, src);   // まず中身を写す（写すコンストラクタを呼ぶ所は、下で作り直す）
  yield copyParts(makePtr(box, 0, st), movePtr(p, 0, st), st, rt, d, cd, node.loc, null, true);
  if (move) { moveFrom(src, st); noteHeapWrite(); }
}
/**
 * dst の st の部分を、src から写す。書いた写すコンストラクタがあれば呼ぶ。なければ（コンパイラが作る写すコンストラクタ）、
 * 基底クラス・フィールドのうち、写すコンストラクタを呼ぶ所だけを順に（gdb はコンパイラが作るものの中に入らないので、印 implicit）
 */
function* copyParts(dst, src, st, rt, d, cd, loc, site, whole) {
  const ov = userCopyCtor(st);
  if (ov) {
    if (whole) {   // 作る前のオブジェクト（写した中身は使わない。コンストラクタが初期化する）
      const obj = locate(dst, st, loc).get();
      assignAggregate(obj, makeStorage(st, 'uninit'));
      unconstructStrings(obj, st);
    }
    const fn = rt.functions.get(ov.key);
    const rest = (ov.params ?? []).slice(1).map(q => q.defaultArg);
    const args = [{ __type__: 'CRef', ptr: src, to: st }, ...(yield argValues([], { ctype: { params: fn.ctype.params.slice(1) } }, rest, null, rt, d, cd))];
    yield callFunction(fn, args, rt, d, cd, loc, null, dst, site);
    return;
  }
  if (st.base && needsCopyCall(st.base)) yield copyParts(movePtr(dst, 0, st.base), movePtr(src, 0, st.base), st.base, rt, d, cd, loc, 'implicit', false);
  for (const f of st.fields) {
    if ((f.owner ?? st) !== st || !needsCopyCall(f.type)) continue;
    const n = isArray(f.type) ? f.type.length : 1, et = isArray(f.type) ? f.type.of : f.type;
    for (let i = 0; i < n; i++) {
      const off = f.offset + i * et.size;
      yield copyParts(movePtr(dst, off, et), movePtr(src, off, et), et, rt, d, cd, loc, 'implicit', true);
    }
  }
}
function implicitMove(st) {
  const ovs = st.cls?.ovs;
  if (!ovs) return true;
  return !ovs.get(`~${st.tag}`) && !ovs.get('operator=')
    && !(ovs.get(st.tag) ?? []).some(o => o.type.params.length === 1 && isRef(o.type.params[0]) && o.type.params[0].to === st);
}

/** メンバー関数の中の this */
function thisOf(env) {
  const s = scopeOf('this', env);
  return s.bindings.get('this');
}

// ── スマートポインタ（ADR-046） ─────────────────────────────────────────────────
// 値はふつうのポインタの値（箱＋ずれ。空なら null）。持ち主の印は、指す箱の __c に置く：owner（'unique'・'shared'）・
// useCount（shared_ptr の持ち主の数）・maker（make_unique・make_shared。画面の箱の見出し）

/** return p; で返すスマートポインタの変数：スコープの終わりに手放さない（呼び出し元が持つ） */
function elideSmart(env, name) {
  for (let sc = env; sc; sc = sc.parent) {
    const e = sc.dtors?.find(x => x.smartVar === name && x.scope === sc);
    if (sc.bindings?.has(name)) { if (e) e.elided = true; return; }
  }
}

/** 式の値を求めたあと：shared_ptr を写した（持ち主が 1 つ増える）・使い捨ての値（文の終わりに手放す） */
function smartAfter(node, v, rt) {
  if (node.smartCopy) { v.base.__c.useCount++; noteHeapWrite(); }
  if (node.smartTemp) { (rt.temps ??= []).push({ smartTemp: v, type: node.ctype, loc: node.loc }); }
}

/** スマートポインタへの変換：nullptr・ポインタ（直接の初期化で持ち主になる）・ほかのスマートポインタ（unique_ptr → shared_ptr、派生 → 基底） */
function smartConvert(v, from, to, loc) {
  if (v === null || v === undefined) return null;
  if (!isPtr(v)) { if (numeric(v) == 0) return null; throw new CRuntimeError('unsupported', '整数をスマートポインタに変換することはできません', loc, 'conversion from integer to a smart pointer'); }
  if (isPointer(from)) adoptPtr(v, to, loc);
  else if (isSmart(from) && from.smart === 'unique' && to.smart === 'shared') { Object.assign(v.base.__c, { owner: 'shared', useCount: 1 }); noteHeapWrite(); }
  return v.to === to.of ? v : movePtr(v, 0, to.of);
}

/** ポインタの指す領域を、スマートポインタの持ち物にする（unique_ptr<T> p(new T)・p.reset(new T)）。new で確保した先頭で、まだ誰も持っていないもの */
function adoptPtr(p, to, loc) {
  const b = p.base;
  const kind = to.smart;
  if (isVarRef(b) || b.__c?.region !== 'heap' || p.offset !== 0) {
    throw new CRuntimeError('bad-free', `new で確保した領域の先頭でないものを ${kind}_ptr に持たせました（${kind}_ptr は指す先を delete で解放します）`, loc, 'attempting free on address which was not malloc()-ed');
  }
  if (b.__c.freed) throw new CRuntimeError('use-after-free', `解放した領域を ${kind}_ptr に持たせました`, loc, 'heap-use-after-free');
  if (b.__c.owner) {
    throw new CRuntimeError('double-free', `ほかのスマートポインタが持っている領域を、もう 1 つの ${kind}_ptr に持たせました（どちらも解放するので、二重解放になります。写すときは shared_ptr を写します）`, loc, 'attempting double-free');
  }
  if ((b.__c.allocKind ?? 'malloc') !== 'new') {
    const how = b.__c.allocKind ?? 'malloc';
    throw new CRuntimeError('bad-free', `${how} で確保した領域を ${kind}_ptr に持たせました（${kind}_ptr は new で確保した 1 つのオブジェクトを delete で解放します）`, loc,
      `alloc-dealloc-mismatch (${how === 'malloc' ? 'malloc' : `operator ${how}`} vs operator delete)`);
  }
  Object.assign(b.__c, { owner: kind }, kind === 'shared' ? { useCount: 1 } : {});
  noteHeapWrite();
}

/** スマートポインタの値 v を手放す：unique_ptr は指す先を壊して解放、shared_ptr は持ち主の数を減らし、0 になったら壊して解放 */
function* releaseSmart(v, t, rt, d, cd, site = null, loc = null) {
  if (!isPtr(v) || t.smart === 'weak') return;
  const b = v.base, c = b.__c;
  if (c.freed) return;
  if (c.owner === 'shared') {
    c.useCount--;
    noteHeapWrite();
    if (c.useCount > 0) return;
  }
  const actual = c.ctype;
  if (isStruct(actual) && hasDtor(actual)) {
    // unique_ptr<Base> で派生クラスのオブジェクトを持つ：delete と同じく、デストラクタが virtual でなければ未定義動作（shared_ptr は作った型で壊す）
    if (c.owner === 'unique' && isStruct(t.of) && actual !== t.of && !t.of.virtualDtor) {
      throw new CRuntimeError('other', `unique_ptr<${t.of.tag}> で ${actual.tag} のオブジェクトを解放しました。${t.of.tag} のデストラクタが virtual でないので、${actual.tag} の部分が壊されません（virtual ~${t.of.tag}() と書きます）`, loc,
        `deleting object of polymorphic class type '${t.of.tag}' which has non-virtual destructor might cause undefined behavior`);
    }
    yield destroy(makePtr(b, 0, actual), actual, rt, d, cd, site ?? 'implicit');   // ~unique_ptr・~shared_ptr の中から呼ぶ
  }
  c.freed = true;
  noteHeapWrite();
}

/**
 * 型 t の値 v の中身を壊す：スマートポインタを手放し（ADR-046）、デストラクタを呼ぶ要素を壊す（ADR-047）。
 * 配列は後ろから、vector・deque は前から（libstdc++ の _Destroy・_M_destroy_data）
 */
function* releaseValue(v, t, rt, d, cd, site = null, loc = null) {
  if (isOwningSmart(t)) return (yield releaseSmart(v, t, rt, d, cd, site, loc));
  if (!Array.isArray(v)) return;
  const idx = [...v.keys()];
  for (const i of isArray(t) ? idx.reverse() : idx) {
    if (isStruct(t.of)) { if (classDtor(t.of)) yield destroy(isArray(t) ? makePtr(v, i * t.of.size, t.of) : elemPtrOf(v, i, t.of), t.of, rt, d, cd, site ?? 'implicit'); }
    else yield releaseValue(v[i], t.of, rt, d, cd, site, loc);
  }
}

/**
 * 移したあとに元に残る値（ADR-047）：vector・string・map は空、スマートポインタは空。暗黙のムーブのないクラス
 * （デストラクタ・写すコンストラクタ・operator= を書いたクラス）は写すので、元の値のまま
 */
function movedRest(x, t) {
  if (isSmart(t)) return null;
  if (isStringType(t)) return new CppString();
  if (isVector(t)) { const v = []; v.__c = { ctype: t }; return v; }
  if (isMap(t)) return makeStorage(t, 'zero');
  if (isArray(t) && Array.isArray(x)) { const a = x.map(e => movedRest(e, t.of)); a.__c = { ctype: t }; return a; }
  if (isStruct(t) && x?.fields) {
    if (!implicitMove(t)) return copyValue(x);
    const fields = {};
    for (const f of t.fields) fields[f.name] = implicitMove(f.owner ?? t) ? movedRest(x.fields[f.name], f.type) : copyValue(x.fields[f.name]);
    return { __type__: 'CStruct', __c: { ctype: t }, fields };
  }
  return x;
}

/** 代入の前の値（ADR-047）：代入で中身が入れ替わる vector の並びと容量を残す（要素の値はそのまま使う） */
function snapshot(x, t) {
  if (isVector(t) && Array.isArray(x)) { const a = [...x]; a.__c = { ctype: t, cap: vecCapacity(x) }; return a; }
  if (isArray(t) && Array.isArray(x)) { const a = x.map(e => snapshot(e, t.of)); a.__c = { ctype: t }; return a; }
  if (isStruct(t) && x?.fields) {
    const fields = {};
    for (const f of t.fields) fields[f.name] = snapshot(x.fields[f.name], f.type);
    return { __type__: 'CStruct', __c: { ctype: t }, fields };
  }
  return x;
}

/** コンテナから取り出した値（もう並びにない要素・本物が作る一時的な写し）を壊す（ADR-047。ライブラリの中から呼ぶ） */
function* destroyDetached(x, t, rt, d, cd, site = null) {
  if (isStruct(t)) {
    if (!classDtor(t) || !x?.fields) return;
    x.__c = rt.alloc.meta(t, 'stack', null);   // 壊す間だけの箱（this が指す先）
    noteHeapWrite();
    yield destroy(makePtr(x, 0, t), t, rt, d, cd, site ?? 'implicit');
    return;
  }
  if (ownsDtor(t)) yield releaseValue(x, t, rt, d, cd, site);
}

/** 領域を取り直した vector：古い要素（移したあとの値）を前から壊す（libstdc++ の __relocate_a。ADR-047） */
function* relocateOld(old, t, rt, d, cd) {
  for (const x of old) yield destroyDetached(movedRest(x, t), t, rt, d, cd);
}

/** 移す代入 dst = move(src) で、左辺の前の中身のうち壊すもの（ADR-047）。暗黙のムーブのないクラスは写す代入 */
function* moveAssignLoss(dst, src, t, rt, d, cd) {
  if (isOwningSmart(t)) { if (dst !== src) yield releaseSmart(dst, t, rt, d, cd, 'implicit'); return; }
  if (isVector(t)) { if (ownsDtor(t)) yield releaseValue(dst, t, rt, d, cd); return; }
  if (isArray(t) && Array.isArray(dst)) { for (let i = 0; i < dst.length; i++) yield moveAssignLoss(dst[i], src[i], t.of, rt, d, cd); return; }
  if (isStruct(t) && dst?.fields) {
    if (!implicitMove(t)) return (yield copyAssignLoss(dst, src, t, rt, d, cd));
    for (const f of t.fields) {
      if (implicitMove(f.owner ?? t)) yield moveAssignLoss(dst.fields[f.name], src.fields[f.name], f.type, rt, d, cd);
      else yield copyAssignLoss(dst.fields[f.name], src.fields[f.name], f.type, rt, d, cd);
    }
  }
}

/**
 * 写す代入 dst = src で、左辺の前の中身のうち壊すもの（ADR-047。libstdc++ の vector::operator=）：右辺の要素の数が
 * 容量を超えれば前の要素をすべて、そうでなければ余った後ろの要素を壊す（deque は容量がないので、余った後ろだけ）
 */
function* copyAssignLoss(dst, src, t, rt, d, cd) {
  if (isVector(t) && Array.isArray(dst)) {
    if (!ownsDtor(t)) return;
    const xlen = src.length;
    if (!t.deque && xlen > vecCapacity(dst)) { yield releaseValue(dst, t, rt, d, cd); return; }
    for (let i = 0; i < Math.min(xlen, dst.length); i++) yield copyAssignLoss(dst[i], src[i], t.of, rt, d, cd);
    for (let i = xlen; i < dst.length; i++) yield destroyDetached(dst[i], t.of, rt, d, cd);
    return;
  }
  if (isArray(t) && Array.isArray(dst)) { for (let i = 0; i < dst.length; i++) yield copyAssignLoss(dst[i], src[i], t.of, rt, d, cd); return; }
  if (isStruct(t) && dst?.fields) for (const f of t.fields) yield copyAssignLoss(dst.fields[f.name], src.fields[f.name], f.type, rt, d, cd);
}

/**
 * vector・deque の [i, j) を消したとき（erase。ADR-047）：残す要素を移す代入で詰め、余った端の要素を壊す（libstdc++ の
 * vector::_M_erase・deque::_M_erase）。orig は消す前の並び。front：deque が先頭の側を詰めた
 */
function* eraseLoss(orig, i, j, t, front, rt, d, cd) {
  const n = orig.length, k = j - i;
  if (!front) {   // 後ろを前へ詰める：k 番目は orig[k + (j - i)] を受け取り、[n - k, n) を壊す
    for (let x = i; x < n - k; x++) yield moveAssignLoss(x < j ? orig[x] : movedRest(orig[x], t), orig[x + k], t, rt, d, cd);
    for (let x = n - k; x < n; x++) yield destroyDetached(x >= j ? movedRest(orig[x], t) : orig[x], t, rt, d, cd);
    return;
  }
  // 前を後ろへ詰める（move_backward）：x 番目（j - 1 から k まで）は orig[x - k] を受け取り、[0, k) を壊す
  for (let x = j - 1; x >= k; x--) yield moveAssignLoss(x >= i ? orig[x] : movedRest(orig[x], t), orig[x - k], t, rt, d, cd);
  for (let x = 0; x < k; x++) yield destroyDetached(x < i ? movedRest(orig[x], t) : orig[x], t, rt, d, cd);
}

/**
 * push_back・insert などに渡す要素の値（ADR-047）。一時的なクラスの値（f() の結果など）は、暗黙のムーブがあれば
 * 本物と同じく中身を移す（あとで文の終わりに壊す一時的な値は、vector・スマートポインタのフィールドが空になる）
 */
function* elemArg(n, et, env, rt, d, cd) {
  if (!n || n.lvalue || n.initList || !isStruct(et) || !implicitMove(et) || !classDtor(et)) return (yield valueOf(n, et, env, rt, d, cd));
  const raw = yield rv(n, env, rt, d, cd);
  if (!isContainer(raw)) return raw;
  const x = copyAggregate(raw);
  moveFrom(raw, et);
  noteHeapWrite();
  return x;
}

/** vector<C> v(n)・v.resize(n) の i 番目の要素を、引数のないコンストラクタで作る（ADR-047。ライブラリの中から呼ぶ） */
function* constructElem(v, i, et, info, loc, env, rt, d, cd) {
  const p = elemPtrOf(v, i, et);
  if (info.key) {
    const fn = rt.functions.get(info.key);
    yield callFunction(fn, (yield argValues([], fn, info.defaults ?? [], env, rt, d, cd)), rt, d, cd, loc, null, p, 'implicit');
  } else {
    yield initMembersDefault(locate(p, et, loc).get(), et, rt, d, cd);
  }
}

/** p.get()・p.reset(…)・p.release()・s.use_count()・w.lock()・w.expired()（ADR-046） */
function* smartCall(node, env, rt, d, cd) {
  const name = node.smartMethod;
  const obj = node.callee.object;
  const t = decay(obj.ctype);
  const p = obj.lvalue ? (yield addrOf(obj, env, rt, d, cd)) : null;
  const v = p ? locate(p, t, obj.loc).get() : (yield rv(obj, env, rt, d, cd));
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  const alive = isPtr(v) && !v.base.__c.freed && (v.base.__c.owner !== 'shared' || v.base.__c.useCount > 0);
  switch (name) {
    case 'get': return isPtr(v) ? v : null;
    case 'use_count': return BigInt(alive && v.base.__c.owner === 'shared' ? v.base.__c.useCount : 0);
    case 'expired': return !alive;
    case 'lock':
      if (!alive) return null;
      v.base.__c.useCount++;
      noteHeapWrite();
      return v;
    case 'release':
      store(p, t, null, node.loc);
      if (isPtr(v)) v.base.__c.owner = null;   // もう誰も持っていない（delete するのは呼んだ側）
      noteHeapWrite();
      return isPtr(v) ? v : null;
    case 'reset': {
      const nv = node.arguments[0] ? convert((yield rv(node.arguments[0], env, rt, d, cd)), decay(node.arguments[0].ctype), t, node.loc) : null;
      store(p, t, nv, node.loc);
      noteHeapWrite();
      if (v !== nv) yield releaseSmart(v, t, rt, d, cd, null, node.loc);   // 新しい値を入れてから、前の先を手放す（libstdc++ の reset と同じ順）
      return undefined;
    }
  }
  throw new CRuntimeError('unsupported', `${t.smart}_ptr のメソッド ${name} は、まだ対応していません`, node.loc, `std::${t.smart}_ptr::${name} is not supported yet`);
}

/** std::move(x)（ADR-046）：値で受け取る所に渡すとき、x から移す（スマートポインタは空、string・vector・map は空になる） */
function* moveCall(node, env, rt, d, cd) {
  const a = node.arguments[0];
  if (!node.moveConsume || !a.lvalue || node.moveConst) return (yield rv(a, env, rt, d, cd));
  const t = decay(a.ctype);
  const tok = rt.recorder.enter(a, env, d, cd);
  const p = yield addrOf(a, env, rt, d, cd);
  const v = locate(p, t, a.loc).get();
  rt.recorder.exit(tok, v);
  if (v === UNINIT) throw uninitError(null, a.loc);
  if (isSmart(t)) { store(p, t, null, a.loc); noteHeapWrite(); return v; }
  if (isThreadType(t) || t.kind === 'future' || t.kind === 'promise') {   // thread・future・promise を移す（段階 2）：元は空になる
    store(p, t, isThreadType(t) ? threadValue(null, 'no thread') : makeFutureLike(t.kind, null), a.loc);
    noteHeapWrite();
    return v;
  }
  if (isStringType(t) || isVector(t) || isMap(t)) {
    const out = isStringType(t) ? v.copy() : isMap(t) ? copyMap(v) : copyAggregate(v);
    moveFrom(v, t);
    noteHeapWrite();
    return out;
  }
  return v;
}

/** デストラクタを呼ぶ必要があるか（クラスかフィールドのクラスにデストラクタがある） */
function hasDtor(st) {
  return classDtor(st);   // vector<C> のフィールドも（ADR-047）
}

/** クラスの配列の要素のクラス（C items[2] の C。ADR-021）。クラスの配列でなければ null */
function arrayClass(t) {
  if (!isArray(t)) return null;
  while (isArray(t)) t = t.of;
  return isStruct(t) && t.cls ? t : null;
}
const arrayCount = (t) => (isArray(t) ? t.length * arrayCount(t.of) : 1);

/**
 * フィールドのメンバーの初期値（int v = 1;・int nums[3] = {1, 2, 3};）の値を入れる。返すのは入れた値（配列は最後の要素の値）。
 * 配列は書いた要素をその値で、残りの要素を 0 にする
 */
function* storeDefaultInit(p, f, args, loc, env, rt, d, cd) {
  if (isArray(f.type)) {
    const et = f.type.of;
    let v = zeroOf(et);
    for (let i = 0; i < f.type.length; i++) {
      const a = args[i];
      v = a ? convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), et, a.loc) : zeroOf(et);
      store(movePtr(p, i * et.size, et), et, v, loc);
    }
    return v;
  }
  const a = args[0];
  const v = a ? convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), f.type, a.loc) : isStringType(f.type) ? new CppString() : zeroOf(f.type);
  store(p, f.type, v, loc);
  return v;
}

/** p から並ぶクラスの配列の要素を、引数のないコンストラクタで順に作る（フィールドの C items[2]。ADR-021） */
function* constructElements(p, t, rt, d, cd, site) {
  const et = arrayClass(t);
  const def = defaultCtor(et);
  for (let i = 0; i < arrayCount(t); i++) {
    const ep = movePtr(p, i * et.size, et);
    if (def) {
      const fn = rt.functions.get(def.key);
      yield callFunction(fn, (yield argValues([], fn, (def.params ?? []).map(q => q.defaultArg), null, rt, d, cd)), rt, d, cd, null, null, ep, site);
    } else yield initMembersDefault(locate(ep, et, null).get(), et, rt, d, cd, site === 'implicit');
  }
}

/** オブジェクトの実際の型（仮想関数の呼び分け。作っている途中・壊している途中は、動いているコンストラクタ・デストラクタのクラス） */
const dynamicType = (obj) => obj.__c.dyn ?? obj.__c.ctype;

/** 仮想関数の呼び分けに使う型を決める（コンストラクタ・デストラクタの始まり、基底クラスを作り終えた所。Phase 7） */
function setDynamic(p, st) {
  if (!st.polymorphic) return;
  const obj = locate(movePtr(p, 0, st), st, null).get();
  if (obj?.__c) { obj.__c.dyn = st; noteHeapWrite(); }
}

/** 参照を返す関数の呼び出しの値：参照の先の値（Phase 8） */
function refValue(node, r) {
  return node.refReturn && r?.__type__ === 'CRef' ? load(r.ptr, r.to, node.loc) : r;
}


/** 既定のコンストラクタ（引数なしで呼べるもの）。なければ null */
const defaultCtor = (st) => st?.cls?.ovs.get(st.tag)?.find(ov => (ov.params ?? []).every(p => p.defaultArg)) ?? null;

/**
 * 基底クラスの部分を作る（Phase 7）：既定のコンストラクタがあれば呼ぶ（site：コンパイラが作るコンストラクタの中からなら implicit）。
 * コンストラクタのない基底クラスは、そのフィールドのクラスのオブジェクトだけを作る
 */
function* constructBase(thisPtr, st, rt, d, cd, site) {
  const bp = movePtr(thisPtr, 0, st.base);
  const def = defaultCtor(st.base);
  if (def) {
    const fn = rt.functions.get(def.key);
    yield callFunction(fn, (yield argValues([], fn, (def.params ?? []).map(q => q.defaultArg), null, rt, d, cd)), rt, d, cd, null, null, bp, site);
  } else {
    yield initMembersDefault(locate(movePtr(thisPtr, 0, thisPtr.to), thisPtr.to, null).get(), st.base, rt, d, cd, site === 'implicit', thisPtr.offset);
  }
}

/** 引数の値（参照の引数・変換・省いた引数の既定値） */
function* argValues(nodes, fn, defaults, env, rt, d, cd) {
  const ps = fn.ctype.params;
  const args = [];
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    if (isRef(ps[i])) { args.push((yield refTo(a, ps[i], env, rt, d, cd))); continue; }
    if (a.copyCtor && isStruct(ps[i])) { args.push((yield copyOf(a, ps[i], env, rt, d, cd))); continue; }   // 写すコンストラクタ（ADR-020）
    const v = yield rv(a, env, rt, d, cd);
    args.push(isStruct(ps[i]) ? v : convert(v, decay(a.ctype), ps[i], a.loc));
  }
  for (let k = 0; k < defaults.length; k++) {
    const e = defaults[k];
    const t = ps[nodes.length + k];
    args.push(isRef(t) ? (yield refTo(e, t, env, rt, d, cd)) : convert((yield rv(e, env, rt, d, cd)), decay(e.ctype), t, e.loc));
  }
  return args;
}

/** コンストラクタを呼ぶ前のオブジェクト：std::string のフィールドもまだ作っていない（?。コンストラクタの初期化で作る） */
function unconstructStrings(box, st) {
  for (const f of st.fields) if (isStringType(f.type)) box.fields[f.name] = UNINIT;
  noteHeapWrite();
}

/**
 * コンストラクタのないクラス：フィールドのクラスのオブジェクトだけ、既定のコンストラクタで作る。
 * implicit：コンパイラが作るコンストラクタの中からの呼び出し（フレームに印。gdb はその中に入らないので、比べるときに外す）
 */
function* initMembersDefault(box, st, rt, d, cd, implicit = true, baseOff = 0) {
  if (st.base) (yield constructBase(makePtr(box, baseOff, st), st, rt, d, cd, implicit ? 'implicit' : null));
  setDynamic(makePtr(box, baseOff, st), st);
  for (const f of st.fields) {
    if ((f.owner ?? st) !== st) continue;   // 基底クラスのフィールドは、基底クラスが作る
    // メンバーの初期値（コンストラクタを書いていないクラス：コンパイラが作るコンストラクタが初期化する）
    if (f.defaultInit && !(isStruct(f.type) && f.type.cls)) {
      const p = makePtr(box, baseOff + f.offset, f.type);
      // コンパイラが作るコンストラクタの中の評価は、ステップとして記録しない（gdb もその中に入らない）
      rt.recorder.muted++;
      try { yield storeDefaultInit(p, f, f.defaultInit.args, f.defaultInit.loc, rt.global, rt, d, cd); } finally { rt.recorder.muted--; }
      continue;
    }
    if (f.defaultInit?.ctor) {
      const fn = rt.functions.get(f.defaultInit.ctor);
      // コンパイラが作るコンストラクタの中の引数の評価は、ステップとして記録しない（gdb もその中に入らない。上の数のフィールドと同じ）
      let args;
      if (implicit) rt.recorder.muted++;
      try { args = yield argValues(f.defaultInit.args, fn, f.defaultInit.defaultArgs ?? [], rt.global, rt, d, cd); } finally { if (implicit) rt.recorder.muted--; }
      yield callFunction(fn, args, rt, d, cd, null, null, makePtr(box, baseOff + f.offset, f.type), implicit ? 'implicit' : null);
      continue;
    }
    if (arrayClass(f.type)) { yield constructElements(makePtr(box, baseOff + f.offset, f.type), f.type, rt, d, cd, 'implicit'); continue; }
    if (!isStruct(f.type) || !f.type.cls) continue;
    const ctors = f.type.cls.ovs.get(f.type.tag);
    const def = ctors?.find(ov => (ov.params ?? []).every(p => p.defaultArg));
    const p = makePtr(box, baseOff + f.offset, f.type);
    const fbox = locate(p, f.type, null).get();
    if (def) (yield callFunction(rt.functions.get(def.key), (yield argValues([], rt.functions.get(def.key), (def.params ?? []).map(q => q.defaultArg), null, rt, d, cd)), rt, d, cd, null, null, p, implicit ? 'implicit' : null));
    else (yield initMembersDefault(fbox, f.type, rt, d, cd, implicit));
  }
}

/**
 * コンストラクタの本体の前：フィールドを宣言の順に初期化する（初期化リストにあれば、その値で）。
 * 委譲（: Counter("anon")）なら、そのコンストラクタを先に呼ぶ。初期化は FieldInit として記録する（「人」のステップが止まる）
 */
function* initMembers(fn, fenv, thisPtr, rt, d, cd) {
  const st = fn.owner;
  if (thisPtr.offset === 0 && thisPtr.base.__c?.ctype === st) unconstructStrings(thisPtr.base, st);
  const del = fn.initList.find(it => it.delegate);
  if (del) {
    const ctor = rt.functions.get(del.delegate);
    yield callFunction(ctor, (yield argValues(del.args, ctor, del.defaultArgs ?? [], fenv, rt, d, cd)), rt, d, cd, del.loc, null, thisPtr);
    return;
  }
  // 基底クラスを先に作る（: Animal(4) と書いたらそのコンストラクタ、書かなければ既定のコンストラクタ。Phase 7）
  if (st.base) {
    const bi = fn.initList.find(x => x.baseInit);
    if (bi?.ctor) {
      const ctor = rt.functions.get(bi.ctor);
      yield callFunction(ctor, (yield argValues(bi.args, ctor, bi.defaultArgs ?? [], fenv, rt, d, cd)), rt, d, cd, bi.loc, null, movePtr(thisPtr, 0, st.base));
    } else (yield constructBase(thisPtr, st, rt, d, cd, null));
    setDynamic(thisPtr, st);   // 基底クラスを作り終えた：ここからは自分のクラスの仮想関数を呼ぶ
  }
  for (const f of st.fields) {
    if ((f.owner ?? st) !== st) continue;   // 基底クラスのフィールドは、基底クラスのコンストラクタが初期化した
    // 初期化子の並びになければ、メンバーの初期値（int v = 1;）で
    const it = fn.initList.find(x => x.field === f) ?? (f.defaultInit ? { ...f.defaultInit, field: f } : null);
    const p = movePtr(thisPtr, f.offset, f.type);
    // フィールドの配列の要素は、コンパイラが作る繰り返しから作る（gdb はその中に入らない。比べるときに外す印 implicit）
    if (arrayClass(f.type) && !it) { yield constructElements(p, f.type, rt, d, cd, 'implicit'); continue; }
    if (isStruct(f.type) && f.type.cls) {
      if (it?.ctor) {
        const ctor = rt.functions.get(it.ctor);
        yield callFunction(ctor, (yield argValues(it.args, ctor, it.defaultArgs ?? [], fenv, rt, d, cd)), rt, d, cd, it.loc, null, p);
      } else (yield initMembersDefault(locate(p, f.type, null).get(), f.type, rt, d, cd, false));
      continue;
    }
    if (!it) {
      // 初期化リストにない std::string は空の文字列（既定のコンストラクタ）。数のフィールドは値が決まらない（? のまま）
      if (isStringType(f.type)) store(p, f.type, new CppString(), fn.loc);
      continue;
    }
    const node = { type: 'FieldInit', loc: it.loc, end: null, range: it.range };
    const tok = rt.recorder.enter(node, fenv, d, cd);
    const v = yield storeDefaultInit(p, f, it.args, it.loc, fenv, rt, d, cd);
    rt.recorder.exit(tok, v);
  }
}

/** オブジェクトを壊す：デストラクタを呼び、フィールドのオブジェクトを逆の順に壊す */
function* destroy(p, st, rt, d, cd, site = null) {
  const dt = st.cls?.ovs.get(`~${st.tag}`)?.[0];
  if (dt) (yield callFunction(rt.functions.get(dt.key), [], rt, d, cd, null, null, p, site));
  else (yield destroyMembers(p, st, rt, d, cd, true));   // デストラクタを書いていない：コンパイラが作るデストラクタの中から
}

/** デストラクタの本体のあと：フィールドのオブジェクトを、宣言の逆の順に壊す */
function* destroyMembers(p, st, rt, d, cd, implicit = false) {
  for (const f of [...st.fields].reverse()) {
    if ((f.owner ?? st) !== st) continue;
    if (ownsDtor(f.type)) { yield releaseValue(locate(movePtr(p, f.offset, f.type), f.type, null).get(), f.type, rt, d, cd, implicit ? 'implicit' : null); continue; }   // ADR-046
    if (hasDtor(f.type)) (yield destroy(movePtr(p, f.offset, f.type), f.type, rt, d, cd, implicit ? 'implicit' : null));
    const et = arrayClass(f.type);
    if (hasDtor(et)) for (let i = arrayCount(f.type) - 1; i >= 0; i--) yield destroy(movePtr(p, f.offset + i * et.size, et), et, rt, d, cd, implicit ? 'implicit' : null);
  }
  // 最後に基底クラスの部分を壊す（作った逆の順。Phase 7）
  if (hasDtor(st.base)) (yield destroy(movePtr(p, 0, st.base), st.base, rt, d, cd, implicit ? 'implicit' : null));
}

/** スコープの終わり：作ったオブジェクトを、作った逆の順に壊す（return で写さずに返したものは除く） */
/**
 * ブロックの中の goto（ADR-049）：i 番目の文から k 番目（ラベル）へ。返すのは次に動かす文の番号。
 * 後ろへ：ラベルより後に作ったオブジェクトのデストラクタを、作った逆の順に呼ぶ（C++。g++ と同じ）。宣言はもう一度動く。
 * 前へ：飛び越えた宣言の変数は、値を入れていない状態で作る（C。C++ は初期化を飛び越える goto を静的な検査で止めている）
 */
function* gotoWithin(node, env, marks, i, k, rt, d, cd) {
  if (k <= i) {
    const keep = env.dtors.slice(0, marks[k]);
    env.dtors = env.dtors.slice(marks[k]);
    yield runDtors(env, rt, d, cd);
    env.dtors = keep;
    return k;
  }
  for (const s of node.body.slice(i + 1, k)) {
    if (s.type !== 'VariableDeclaration' || s.localStatic) continue;
    for (const decl of s.declarations) if (decl.id && decl.syncArgs === undefined && !decl.bindNames) declareVar(env, decl.id.name, decl.ctype, rt, 'uninit');
  }
  return k;
}

function* runDtors(scope, rt, d, cd, site = null) {
  const list = scope.dtors;
  scope.dtors = [];
  for (const box of list.reverse()) {
    if (box.smartVar !== undefined && box.elided) continue;
    if (box.syncVar !== undefined) { yield syncRelease(box, rt); continue; }   // thread・lock_guard・unique_lock（ADR-048）
    if (box.smartVar !== undefined) { yield releaseValue(box.scope.bindings.get(box.smartVar), box.type, rt, d, cd, site, box.loc); continue; }   // スマートポインタの変数（ADR-046）
    if (box.arrayDtor) {   // クラスの配列（ADR-021）：後ろの要素から
      for (let i = box.n - 1; i >= 0; i--) yield destroy(makePtr(box.arr, i * box.et.size, box.et), box.et, rt, d, cd, site ?? box.site);
      continue;
    }
    if (box.__c.elided) continue;
    // site 'unwind'：例外が抜けるときのデストラクタ（ライブラリの中から呼ばれるので gdb は止まらない。比べるときに外す）
    yield destroy(makePtr(box, 0, box.__c.ctype), box.__c.ctype, rt, d, cd, site);
  }
}

/**
 * クラスの配列の要素を作る（ADR-021）：{ } に書かなかった要素（from から）を、引数のないコンストラクタで順に作り、
 * デストラクタを呼ぶ印をスコープに置く。site：同じ所から続けて呼ぶコンストラクタ・デストラクタ（gdb との比較が 1 回にまとめる。new[] と同じ）
 */
function* constructArray(env, arr, decl, rt, d, cd) {
  const et = decl.arrayElem;
  const site = `array:${decl.loc.line}:${decl.loc.column}`;
  const fn = decl.arrayCtor ? rt.functions.get(decl.arrayCtor) : null;
  for (let i = decl.arrayFrom; i < decl.arrayCount; i++) {
    const p = makePtr(arr, i * et.size, et);
    if (fn) yield callFunction(fn, (yield argValues([], fn, decl.arrayDefaults ?? [], env, rt, d, cd)), rt, d, cd, decl.loc, null, p, site);
    else yield initMembersDefault(locate(p, et, decl.loc).get(), et, rt, d, cd);
  }
  if (decl.arrayDtor) { env.dtors.push({ arrayDtor: true, arr, et, n: decl.arrayCount, site: null }); noteHeapWrite(); }   // デストラクタは gdb も要素ごとに止まる
}

/** 文の終わり：一時的なオブジェクト（Counter(3).get() の Counter(3) など）を、作った逆の順に壊す */
function* destroyTemps(rt, d, cd) {
  if (!rt.temps?.length) return;
  const list = rt.temps;
  rt.temps = [];
  for (const box of list.reverse()) {
    if (box.smartTemp) { yield releaseSmart(box.smartTemp, box.type, rt, d, cd, null, box.loc); continue; }   // make_unique<T>(…) の使い捨て（ADR-046）
    if (isVector(box.__c.ctype)) { yield releaseValue(box, box.__c.ctype, rt, d, cd); continue; }   // 関数が返した vector の使い捨て（ADR-047）
    yield destroy(makePtr(box, 0, box.__c.ctype), box.__c.ctype, rt, d, cd);
  }
}

/** Counter(5)・Counter{1, 2}：一時的なオブジェクトを作る */
function* construct(node, env, rt, d, cd) {
  if (node.syncArgs !== undefined) return (yield syncTemp(node, env, rt, d, cd));   // thread(f)・chrono::milliseconds(100)（ADR-048）
  const st = node.ctype;
  if (isExc(st)) {   // runtime_error("…")
    const a = node.args[0];
    const msg = a ? textBytes((yield rv(a, env, rt, d, cd)), decay(a.ctype), a.loc) : [...new TextEncoder().encode('std::exception')];
    return { __type__: 'CppException', __c: { ctype: st }, msg: [...msg] };
  }
  if (isStringType(st)) {   // string("ab")（一時的な string）
    if (node.fill) {   // string(3, 'x')
      const n = Number(convert((yield rv(node.args[0], env, rt, d, cd)), decay(node.args[0].ctype), T.long, node.args[0].loc));
      const c = convert((yield rv(node.args[1], env, rt, d, cd)), decay(node.args[1].ctype), T.char, node.args[1].loc);
      if (n < 0 || n > 1 << 20) throw new CRuntimeError('uncaught', `string の文字の数（${n}）が正しくありません`, node.args[0].loc, "terminate called after throwing an instance of 'std::length_error'").cpp('std::length_error', 'basic_string::_M_create');
      return new CppString(Array(n).fill((c instanceof CChar ? c.code : Number(c)) & 0xff));
    }
    const a = node.args[0];
    return a ? convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), st, a.loc) : new CppString();
  }
  if (node.mapInit) {   // map<string, int>()（一時的な map）
    const m = makeStorage(st, 'zero', rt.alloc.meta(st, 'stack', null));
    assignAggregate(m, (yield buildMap(node.mapInit, st, env, rt, d, cd)));
    return m;
  }
  if (node.vecInit) {   // vector<int>(3)（一時的な vector）
    const v = makeStorage(st, 'zero', rt.alloc.meta(st, 'stack', null));
    assignAggregate(v, (yield buildVector(node.vecInit, st, env, rt, d, cd)));
    return v;
  }
  const box = makeStorage(st, 'uninit', rt.alloc.meta(st, 'stack', null));
  if (node.aggregate) {
    for (let i = 0; i < node.args.length; i++) {
      const a = node.args[i];
      store(makePtr(box, st.fields[i].offset, st.fields[i].type), st.fields[i].type,
        convert((yield rv(a, env, rt, d, cd)), decay(a.ctype), st.fields[i].type, a.loc), a.loc);
    }
  } else if (node.ctor) {
    const ctor = rt.functions.get(node.ctor);
    yield callFunction(ctor, (yield argValues(node.args, ctor, node.defaultArgs ?? [], env, rt, d, cd)), rt, d, cd, node.loc, null, makePtr(box, 0, st), node.emplaced ? 'implicit' : null);   // emplace_back(…)：ライブラリの中から作る（ADR-047）
  } else (yield initMembersDefault(box, st, rt, d, cd));
  if (node.tempDtor && !node.prvalueConsumed) (rt.temps ??= []).push(box);
  return box;
}

/** obj.f()・p->f()・メンバー関数の中の f() */
function* methodCallRt(node, env, rt, d, cd) {
  const m = node.method;
  let fn = rt.functions.get(m.key);
  let thisPtr = null;
  if (m.isStatic) { /* static のメンバー関数：this がない（ADR-023） */ } else if (!m.obj) thisPtr = thisOf(env);
  else if (m.arrow) {
    thisPtr = yield rv(m.obj, env, rt, d, cd);
    if (thisPtr === null || thisPtr === UNINIT) locate(thisPtr, m.owner, m.obj.loc);   // ヌル・値のないポインタの説明
  } else if (m.obj.lvalue) thisPtr = (yield addrOf(m.obj, env, rt, d, cd));
  else {
    const v = yield rv(m.obj, env, rt, d, cd);
    thisPtr = makePtr(v, 0, m.owner);
  }
  // 仮想関数：オブジェクトの実際の型（作っている途中・壊している途中なら、そのコンストラクタ・デストラクタのクラス）の表から選ぶ（Phase 7）
  let key = m.key;
  if (m.vsig) {
    const obj = locate(thisPtr, m.owner, node.loc).get();
    key = dynamicType(obj).vtable?.get(m.vsig);
    fn = key && rt.functions.get(key);
    if (!fn) throw new CRuntimeError('other', '純粋仮想関数（= 0）を呼び出しました（作っている途中か、壊している途中のオブジェクトです）', node.loc, 'pure virtual method called');
  }
  // 基底クラスのメンバー関数：this はそのクラスへのポインタ（Phase 7）
  if (thisPtr && isPtr(thisPtr) && thisPtr.to !== fn.owner) thisPtr = movePtr(thisPtr, 0, fn.owner);
  rt.recorder.record(node.callee, env, d, cd, () => fnValue(key, rt));
  const args = yield argValues(node.arguments, fn, node.defaultArgs ?? [], env, rt, d, cd);
  const r = yield callFunction(fn, args, rt, d, cd, node.loc, node, thisPtr);
  if (node.tempDtor && !node.prvalueConsumed && isContainer(r)) (rt.temps ??= []).push(r);
  return r;
}

/** catch の型 want で、投げた値（型 t）を捕まえられるか */
function catches(want, t) {
  const w = isRef(want) ? want.to : want;
  if (isExc(w)) return isExc(t) && excDerives(t, w);
  if (isPointer(w) && isPointer(t)) return isCharType(w.to) && isCharType(t.to) || sameTypeName(w, t);
  return sameTypeName(w, t);
}
const sameTypeName = (a, b) => typeName(a) === typeName(b);

/**
 * try … catch（ADR-009 の追記 5c）。例外を捕まえたら、合う catch の引数に値を入れ（CatchBinding。「人」のステップが止まる）、
 * その本体を実行する。合う catch がなければ外へ
 */
function* tryStatement(node, env, rt, d, cd) {
  let thrown;
  try {
    return yield evaluate(node.block, env, rt, d, cd);
  } catch (e) {
    if (!(e instanceof CppThrow)) throw e;
    thrown = e;
  }
  const h = node.handlers.find(x => x.all || catches(x.param.ctype, thrown.type));
  if (!h) throw thrown;
  const henv = new CScope(env, 'block');
  (rt.caught ??= []).push(thrown);
  try {
    const binding = { type: 'CatchBinding', loc: h.param?.loc ?? h.loc, end: null, range: h.param?.range ?? h.range };
    rt.recorder.record(binding, henv, d, cd, () => {
      if (!h.param?.name) return thrown.value;
      const t = h.param.ctype;
      declareVar(henv, h.param.name, t, rt, 'uninit');
      if (isRef(t)) {
        const boxType = array(thrown.type, 1);
        const box = makeStorage(boxType, 'zero', rt.alloc.meta(boxType, 'stack', null));
        box[0] = thrown.value;
        henv.bindings.set(h.param.name, { __type__: 'CRef', ptr: makePtr(box, 0, thrown.type), to: thrown.type });
      } else if (isStruct(t)) assignAggregate(henv.bindings.get(h.param.name), thrown.value);
      else henv.bindings.set(h.param.name, copyValue(thrown.value));
      return thrown.value;
    });
    return yield evaluate(h.body, henv, rt, d, cd);
  } finally {
    rt.caught.pop();
    killScope(henv);
  }
}

/** ストリームのメソッド（ADR-052）：ss.str()・ss.str(s)・eof()・fail()・good()・clear()・precision・width・fill */
function* streamMethodCall(node, env, rt, d, cd) {
  const name = node.streamMethod;
  const s = yield rv(node.callee.object, env, rt, d, cd);
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name, params: [] }));
  const a = node.arguments[0];
  const v = a ? (yield rv(a, env, rt, d, cd)) : undefined;
  const f = s.fmt;
  switch (name) {
    case 'str':
      if (!a) return new CppString([...s.bytes]);
      setStreamText(s, textBytes(v, decay(a.ctype), node.loc));
      noteHeapWrite();
      return undefined;
    case 'eof': return s.eof;
    case 'fail': return s.fail;
    case 'good': return !s.fail && !s.eof;
    case 'clear':
      if (s.fail || s.eof) { s.fail = false; s.eof = false; noteHeapWrite(); }
      return undefined;
    case 'fill': {
      const old = new CChar((f.fill << 24) >> 24);
      if (a) f.fill = Number(numeric(v)) & 0xff;
      return old;
    }
    default: {   // precision・width：引数があれば入れ替えて、前の値を返す
      const key = name;
      const old = BigInt(f[key]);
      if (a) f[key] = Number(convert(v, decay(a.ctype), T.long, a.loc));
      return old;
    }
  }
}

/** cout << x・cin >> x（ADR-009）。ストリームを返す */
function* streamOp(node, env, rt, d, cd) {
  const s = yield rv(node.left, env, rt, d, cd);
  if (node.stream === 'out') {
    const v = yield rv(node.right, env, rt, d, cd);
    if (v?.__type__ === 'CManip' && v.op) { applyManip(s, v); return s; }   // setw(8)・fixed（ADR-052）：書式の状態を変える。何も書かない
    if (s.fail || s.eof) return s;   // 最後まで読んだ・失敗した stringstream には書かれない（clear() のあとなら書ける。libstdc++ と同じ）
    const bytes = streamBytes(v, boolResult(node.right) ? T.bool : decay(node.right.ctype), node.loc, s.fmt);
    if (isStringStreamValue(s)) { writeStringStream(s, bytes); noteHeapWrite(); }
    else if (s.name === 'cerr') rt.writeErr(bytes); else rt.write(bytes);
    return s;
  }
  const p = yield addrOf(node.right, env, rt, d, cd);
  // 失敗したストリームからは読まない（変数は変えない）。最後まで読んだ（eof）ストリームから読もうとすると失敗になる
  if (s.fail || s.eof) { if (!s.fail) { s.fail = true; noteHeapWrite(); } return s; }
  const t = node.right.ctype;
  const rd = readerOf(s, rt.input);
  const r = streamRead(rd, t);
  // 読んでいる途中で終わりに着いたら eof（読めていれば失敗ではない）。文字列のストリームは、読む位置が進む（画面が見せる）
  if (rd.hitEnd && !s.eof) { s.eof = true; noteHeapWrite(); }
  if (isStringStreamValue(s)) noteHeapWrite();
  if (r.codes && isStringType(t)) {   // std::string：空白までの 1 語
    locate(p, T.string, node.loc).set(new CppString(r.codes));
    return s;
  }
  if (r.codes) {
    // char の配列：読んだ文字と \0（入りきらなければ範囲の外の書き込み）
    r.codes.forEach((c, i) => store(movePtr(p, i, T.char), T.char, new CChar((c << 24) >> 24), node.loc));
    store(movePtr(p, r.codes.length, T.char), T.char, new CChar(0), node.loc);
    return s;
  }
  if (!r.ok) { s.fail = true; noteHeapWrite(); }
  if (r.value !== undefined) store(p, t, convert(r.value, isFloating(t) ? T.double : t.size === 8 ? T.long : r.value instanceof CChar ? T.char : T.int, t, node.loc), node.loc);
  return s;
}

function* unary(node, env, rt, d, cd) {
  const op = node.operator;
  if (op === '&' && isFunc(node.argument.ctype)) return (yield rv(node.argument, env, rt, d, cd));   // &add：関数へのポインタ（add と同じ）
  if (op === '&') return (yield addrOf(node.argument, env, rt, d, cd));
  const v = yield rv(node.argument, env, rt, d, cd);
  const from = decay(node.argument.ctype);
  if (op === '!') return truthy(v, node.loc) ? 0 : 1;
  const t = node.ctype;
  const x = convert(v, from, t, node.loc);
  if (op === '+') return x;
  if (op === '-') {
    if (isFloating(t)) return -x;
    if (t.size === 8) {
      if (t.signed && x === -(2n ** 63n)) throw new CRuntimeError('overflow', `-(${x}) は ${typeName(t)} に入りません`, node.loc, `negation of ${x} cannot be represented in type '${typeName(t)}'`);
      return wrapInt(-x, t);
    }
    if (t.signed && x === -2147483648) throw new CRuntimeError('overflow', `-(${x}) は int に入りません`, node.loc, `negation of ${x} cannot be represented in type 'int'; cast to an unsigned type to negate this value to itself`);
    return wrapInt(-x, t);
  }
  if (op === '~') return t.size === 8 ? wrapInt(~x, t) : wrapInt(~x, t);
  throw new CCompileError(`まだ対応していない演算子です（${op}）`, node.loc, `unsupported operator ${op}`);
}

/** 2 項演算（BinaryExpression） */
function binary(node, a, b, loc) {
  return binaryOp(node.operator, a, decay(node.left.ctype), b, decay(node.right.ctype), node.cmpType ?? node.ctype, loc);
}

/**
 * pair の比べる演算（<utility> の定義どおり。ADR-033）：== は first と second がどちらも等しい、< は
 * x.first < y.first || (!(y.first < x.first) && x.second < y.second)。!=・>・<=・>= は == と < から作る（NaN でも本物と同じ結果）
 */
export function pairCompare(op, x, y, t, loc) {
  const leaf = (o, a, b, ft) => (isPair(ft) ? pairCompare(o, a, b, ft, loc)
    : binaryOp(o, a, ft, b, ft, isStringType(ft) ? null : promote(ft), loc) === 1);
  const [f, s] = t.fields;
  const lt = (a, b) => leaf('<', a.fields.first, b.fields.first, f.type)
    || (!leaf('<', b.fields.first, a.fields.first, f.type) && leaf('<', a.fields.second, b.fields.second, s.type));
  switch (op) {
    case '==': return leaf('==', x.fields.first, y.fields.first, f.type) && leaf('==', x.fields.second, y.fields.second, s.type);
    case '!=': return !pairCompare('==', x, y, t, loc);
    case '<': return lt(x, y);
    case '>': return lt(y, x);
    case '<=': return !lt(y, x);
    default: return !lt(x, y);   // >=
  }
}

/** 2 項演算。t は演算の型（比べる演算は比べる型、ポインタの比較は null） */
/** std::string・char *・char の中身のバイト列（文字列の + と比べる演算） */
function textBytes(v, t, loc) {
  if (isCppString(v)) return v.bytes;
  if (v instanceof CChar) return [v.code & 0xff];
  return readCString(v, loc);
}

function binaryOp(op, a, at, b, bt, t, loc) {
  if (isStringType(at) || isStringType(bt)) {
    // std::string の + と比べる演算（ADR-009 の追記 5a）。比べるのはバイトの辞書順（libstdc++ の compare と同じ）
    const x = textBytes(a, at, loc), y = textBytes(b, bt, loc);
    if (op === '+') return new CppString([...x, ...y]);
    let c = 0;
    for (let i = 0; i < Math.min(x.length, y.length) && c === 0; i++) c = x[i] - y[i];
    if (c === 0) c = x.length - y.length;
    return { '==': c === 0, '!=': c !== 0, '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op] ? 1 : 0;
  }
  // イテレーターの演算（ADR-038）：vector・string はポインタと同じ値で、使えるか・範囲の中かを確かめる。map・set は == と != だけ
  if (isRandomIter(at) || isRandomIter(bt)) {
    switch (op) {
      case '+': return isRandomIter(at) ? iterMove(a, Number(numeric(b)), loc) : iterMove(b, Number(numeric(a)), loc);
      case '-': return isRandomIter(bt) ? BigInt(iterDistance(a, b, loc)) : iterMove(a, -Number(numeric(b)), loc);
      default: {
        compareIters(a, b, loc);
        const x = a.offset, y = b.offset;
        return { '==': x === y, '!=': x !== y, '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[op] ? 1 : 0;
      }
    }
  }
  if (isIter(at)) return (op === '==') === nodeEqual(a, b, loc) ? 1 : 0;
  // ポインタの演算
  if (isPointer(at) || isPointer(bt)) {
    // ポインタと比べる整数の 0（C++ の nullptr・NULL は 0）は、ヌルポインタ
    if (!isPointer(at) && numeric(a) == 0) a = null;
    if (!isPointer(bt) && numeric(b) == 0) b = null;
    switch (op) {
      case '+': return isPointer(at) ? ptrAdd(a, b, loc) : ptrAdd(b, a, loc);
      case '-':
        if (isPointer(bt)) {
          if (a === null || b === null || a.base !== b.base) {
            if (a === b) return 0n;
            throw new CRuntimeError('pointer', '別々の配列を指すポインタどうしの引き算はできません', loc, 'subtraction of pointers to different objects');
          }
          return BigInt(Math.trunc((a.offset - b.offset) / Math.max(at.to.size, 1)));
        }
        return ptrAdd(a, -Number(numeric(b)), loc);
      case '==': case '!=': {
        const same = a === b || (a !== null && b !== null && isPtr(a) && isPtr(b) && a.base === b.base && a.offset === b.offset);
        return (op === '==') === same ? 1 : 0;
      }
      default: {
        const x = ptrAddr(a), y = ptrAddr(b);
        return { '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[op] ? 1 : 0;
      }
    }
  }
  switch (op) {
    case '<': case '>': case '<=': case '>=': case '==': case '!=': {
      const x = convert(a, at, t, loc), y = convert(b, bt, t, loc);
      const r = op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : op === '>=' ? x >= y : op === '==' ? x === y : x !== y;
      return r ? 1 : 0;
    }
    case '<<': case '>>': {
      const x = convert(a, at, t, loc);
      return shift(op, numeric(x), numeric(b), t, loc);
    }
  }
  const x = convert(a, at, t, loc), y = convert(b, bt, t, loc);
  return arith(op, x, y, t, loc);
}

// ── 初期化 ─────────────────────────────────────────────────────────────────────

/** 初期化子の値（配列・構造体は、書いていない要素を 0 にした中身） */
function* initialValue(env, type, init, rt, d, cd) {
  if (isArray(type) || isStruct(type)) {
    const box = makeStorage(type, 'zero');
    yield initAggregate(box, type, init, env, rt, d, cd);
    return box;
  }
  return convert((yield rv(init, env, rt, d, cd)), decay(init.ctype), type, init.loc);
}

function* initAggregate(box, type, init, env, rt, d, cd) {
  if (init.isString && isArray(type)) {
    init.value.forEach((c, i) => { if (i < type.length) box[i] = new CChar((c << 24) >> 24); });
    return;
  }
  if (!init.initList) {
    // 構造体の値で初期化（Point q = p;）。写すコンストラクタを書いたクラスは、それを呼ぶ（ADR-020）
    if (init.copyCtor) yield copyInto(box, init, type, env, rt, d, cd);
    else assignAggregate(box, (yield rv(init, env, rt, d, cd)));
    return;
  }
  if (isArray(type)) {
    let i = 0;
    for (const e of init.elements) {
      if (e.designator) i = e.designator.index;
      // クラスの配列の要素 C(8)：コンストラクタを要素そのものに対して呼ぶ（一時的なオブジェクトを作って写さない。ADR-021）
      if (e.type === 'ConstructExpression' && e.ctor && e.ctype === type.of) {
        const ctor = rt.functions.get(e.ctor);
        const args = yield argValues(e.args, ctor, e.defaultArgs ?? [], env, rt, d, cd);
        unconstructStrings(box[i], type.of);
        yield callFunction(ctor, args, rt, d, cd, e.loc, null, makePtr(box, i * type.of.size, type.of));
      } else yield setElement(box, i, type.of, e, env, rt, d, cd);
      i++;
    }
    return;
  }
  for (const e of init.elements) (yield setElement(box.fields, e.field, type.fields.find(f => f.name === e.field).type, e, env, rt, d, cd));
  // { … } に書かなかったフィールドは、メンバーの初期値（int y = 2;）があればその値（C++14 の集成体の初期化）
  const given = new Set(init.elements.map(e => e.field));
  for (const f of type.fields) {
    const di = f.defaultInit;
    if (given.has(f.name) || !di || (!di.args.length && !di.arrayInit) || (isStruct(f.type) && f.type.cls)) continue;
    // メンバーの初期値の評価は、ステップとして記録しない（宣言の 1 行の中で入る。gdb もその途中で止まらない）
    rt.recorder.muted++;
    try { yield storeDefaultInit(makePtr(box, f.offset, f.type), f, di.args, di.loc, rt.global, rt, d, cd); } finally { rt.recorder.muted--; }
  }
}

function* setElement(holder, key, type, e, env, rt, d, cd) {
  if (isArray(type) || isStruct(type)) {
    yield initAggregate(holder[key], type, e, env, rt, d, cd);
    return;
  }
  const x = e.initList ? e.elements[0] : e;
  holder[key] = convert((yield rv(x, env, rt, d, cd)), decay(x.ctype), type, x.loc);
  noteHeapWrite();
}

// ── 関数 ───────────────────────────────────────────────────────────────────────

/** 呼び出し先の値（画面がユーザー定義の関数の呼び出しと見なす形。JavaVisualizer の ADR-003） */
function fnValue(name, rt) {
  let v = rt.fnValues.get(name);
  if (!v) {
    const fn = rt.functions.get(name);
    v = { __type__: 'JSFunction', name: fn?.id.name ?? name, params: fn ? fn.params.map(p => p.name) : [] };   // 多重定義の鍵でなく、関数の名前で見せる
    rt.fnValues.set(name, v);
  }
  return v;
}

/**
 * qsort・bsearch（Phase 6a。ADR-010）：比べ方の関数を、本物（glibc 2.39）と同じ順に呼び、要素を同じ時期に動かす
 * （比べ方の関数の中で止まると、呼び出し元の配列の並べ替えの途中が見える。gdb との比較もそれを読む）。
 * - qsort：上から分けるマージソート（左半分は n / 2 個）。比べて 0 以下なら左を取る。併合した列は、併合が終わってから配列へ書き戻す。
 *   要素が 32 バイトより大きいときは、要素を指すポインタを並べ替え、最後にまとめて動かす（比べている間は配列が変わらない）
 * - bsearch：(key, 要素) の順に比べる二分探索
 */
function* librarySearch(name, args, node, rt, d, cd) {
  const fname = name;
  const elemPtr = (base, i, size) => movePtr(base, i * size, T.void);
  const read = (p, size) => scalarRange(p, size, node.loc, { writing: false, fn: fname }).map(x => x.ref.get());
  const write = (p, size, vals) => scalarRange(p, size, node.loc, { writing: true, fn: fname }).forEach((x, k) => x.ref.set(vals[k]));
  const cmpFn = (v) => {
    const fn = rt.functions.get(fnTarget(v, node.loc).key);
    if (!fn) throw new CCompileError(`関数 ${v.name} は宣言だけで、定義（本体）がありません`, node.loc, `undefined reference to \`${v.name}'`);
    return fn;
  };
  // 比べ方の関数を呼ぶ（呼び出し元は qsort・bsearch の式。返す値を使う）
  function* compare(fn, a, b) { return Number(numeric((yield callFunction(fn, [a, b], rt, d, cd, node.loc, { discarded: false })))); }
  if (name === 'bsearch') {
    const [key, base] = args;
    const n = Number(args[2]), size = Number(args[3]);
    if (n === 0) return null;
    const fn = cmpFn(args[4]);
    let l = 0, u = n;
    while (l < u) {
      const idx = Math.floor((l + u) / 2);
      const p = elemPtr(base, idx, size);
      read(p, size);   // 配列の範囲の外・解放後などを、比べる前に知らせる
      const c = yield compare(fn, key, p);
      if (c < 0) u = idx;
      else if (c > 0) l = idx + 1;
      else return p;
    }
    return null;
  }
  const base = args[0];
  const n = Number(args[1]), size = Number(args[2]);
  if (n <= 1) return undefined;
  const fn = cmpFn(args[3]);
  for (let i = 0; i < n; i++) read(elemPtr(base, i, size), size);   // 範囲の外を先に知らせる（本物は壊れたまま進む）
  if (size > 32) {
    // 間接の並べ替え：要素の位置の列を並べ替える
    function* msortIdx(t, lo, cnt) {
      if (cnt <= 1) return;
      let n1 = Math.floor(cnt / 2), n2 = cnt - n1;
      yield msortIdx(t, lo, n1);
      yield msortIdx(t, lo + n1, n2);
      let i1 = lo, i2 = lo + n1;
      const tmp = [];
      while (n1 > 0 && n2 > 0) {
        if ((yield compare(fn, elemPtr(base, t[i1], size), elemPtr(base, t[i2], size))) <= 0) { tmp.push(t[i1++]); n1--; }
        else { tmp.push(t[i2++]); n2--; }
      }
      while (n1-- > 0) tmp.push(t[i1++]);
      tmp.forEach((x, k) => { t[lo + k] = x; });
    }
    const order = Array.from({ length: n }, (_, i) => i);
    yield msortIdx(order, 0, n);
    const vals = order.map(i => read(elemPtr(base, i, size), size));
    vals.forEach((v, i) => write(elemPtr(base, i, size), size, v));
    return undefined;
  }
  function* msort(lo, cnt) {
    if (cnt <= 1) return;
    let n1 = Math.floor(cnt / 2), n2 = cnt - n1;
    yield msort(lo, n1);
    yield msort(lo + n1, n2);
    let i1 = lo, i2 = lo + n1;
    const tmp = [];
    while (n1 > 0 && n2 > 0) {
      if ((yield compare(fn, elemPtr(base, i1, size), elemPtr(base, i2, size))) <= 0) { tmp.push(read(elemPtr(base, i1, size), size)); i1++; n1--; }
      else { tmp.push(read(elemPtr(base, i2, size), size)); i2++; n2--; }
    }
    while (n1-- > 0) tmp.push(read(elemPtr(base, i1++, size), size));
    tmp.forEach((v, k) => write(elemPtr(base, lo + k, size), size, v));   // 併合した分を書き戻す（残りの右側はもとの場所にある）
  }
  yield msort(0, n);
  return undefined;
}

/**
 * ラムダ式を評価する（Phase 6b。ADR-010 の追記）：クロージャ（キャプチャした値）を作る。値のキャプチャは、この時点の値のコピー。
 * 参照のキャプチャは、外の変数の場所を指す参照
 */
function* makeClosure(node, env, rt, d, cd) {
  const captures = [];
  for (const c of node.captured) {
    if (c.init) {   // [m = k + 1]：この時点の式の値
      const v = yield rv(c.init, env, rt, d, cd);
      captures.push({ name: c.name, byRef: false, type: c.type, value: isStruct(c.type) || isStringType(c.type) || isVector(c.type) ? copyValue(v) : convert(v, decay(c.init.ctype), c.type, c.init.loc) });
      continue;
    }
    const at = { type: 'Identifier', name: c.name, loc: node.loc };
    if (c.byRef) {
      const p = yield addrOf(at, env, rt, d, cd);
      captures.push({ name: c.name, byRef: true, type: c.type, value: { __type__: 'CRef', ptr: movePtr(p, 0, c.type), to: c.type } });
      continue;
    }
    const p = yield addrOf(at, env, rt, d, cd);
    const v = locate(p, c.type, node.loc).get();
    if (v === UNINIT) throw uninitError(c.name, node.loc);
    captures.push({ name: c.name, byRef: false, type: c.type, value: copyValue(v) });
  }
  return { __type__: 'CClosure', name: node.lambdaName, lambda: node, captures };
}

/** クロージャを呼ぶ：ラムダ式の本体を、キャプチャした変数と引数を置いたフレームで実行する */
function* callClosure(cl, args, rt, d, cd, loc, callNode = null, site = null) {
  const L = cl.lambda;
  if (!L.fnObj) noteHeapWrite();   // ラムダ式の構文木のノードに書き足す（クロージャの写しはこのノードも写す。write-tracking.js）
  L.fnObj ??= { id: { name: cl.name }, params: L.params, body: L.body, returnType: L.returnType, bodyEnd: L.bodyEnd, loc: L.loc, lambda: true };
  return yield callFunction(L.fnObj, args, rt, d, cd, loc, callNode, null, site, cl.captures);
}

/**
 * 演算子の関数を呼ぶ（Phase 7c。ADR-012）。メンバー関数なら左のオペランドが this。ostream & の引数には、ストリームそのものを渡す
 */
function* callOperator(node, env, rt, d, cd) {
  const oc = node.opCall;
  const fn = rt.functions.get(oc.key);
  let thisPtr = null;
  if (oc.owner) {
    const p = oc.obj.lvalue ? (yield addrOf(oc.obj, env, rt, d, cd)) : makePtr((yield rv(oc.obj, env, rt, d, cd)), 0, oc.owner);
    thisPtr = movePtr(p, 0, oc.owner);
  }
  const later = thisPtr && node.type === 'AssignmentExpression' ? placeAfterRight(oc.obj, thisPtr) : null;   // v[i] = f()：右辺が先（ADR-050）
  const ps = fn.ctype.params;
  const args = [];
  for (let i = 0; i < oc.args.length; i++) {
    const a = oc.args[i], p = ps[i];
    if (isRef(p) && isStream(p.to)) args.push((yield rv(a, env, rt, d, cd)));
    else if (isRef(p)) args.push((yield refTo(a, p, env, rt, d, cd)));
    else if (a.copyCtor && isStruct(p)) args.push((yield copyOf(a, p, env, rt, d, cd)));   // 写すコンストラクタ（ADR-020）
    else {
      const v = yield rv(a, env, rt, d, cd);
      args.push(isStruct(p) ? v : convert(v, decay(a.ctype), p, a.loc));
    }
  }
  if (later) thisPtr = later(thisPtr);
  const r = yield callFunction(fn, args, rt, d, cd, node.loc, node, thisPtr);
  if (node.tempDtor && !node.prvalueConsumed && isContainer(r)) (rt.temps ??= []).push(r);
  return r;
}

/** 関数へのポインタの指す関数（ヌル・値のないポインタは、本物では落ちる。未定義動作として止める） */
function fnTarget(v, loc) {
  if (v === UNINIT) throw uninitError(null, loc);
  if (v === null) throw new CRuntimeError('null', 'NULL の関数へのポインタを呼び出そうとしました', loc, 'SEGV on unknown address 0x000000000000 (pc 0x000000000000)');
  return v;
}

/** 可変長引数に渡すときの型（float → double、int より小さい整数 → int） */
function defaultPromotion(t) {
  if (t === T.float) return T.double;
  return promote(t);
}

// ── 可変長引数（<stdarg.h>。ADR-031） ─────────────────────────────────────────
//
// 呼ばれた関数のフレームに、... に渡された引数の箱（名前は ...。VA_SLOT の配列）を置く。要素の型（既定の格上げをした型）は
// 箱の __c.types に持つ。va_list の値は、その箱の次に読む要素を指すポインタ（メモリのビューは矢印、配列のビューは印で見せる）。
// va_start の前・va_end の後は、値を入れていない（?）。va_start したのに va_end していない va_list は rt.vaOpen に持つ

/** ... に渡された引数の箱を作り、関数のスコープに置く */
function varargsBox(fn, args, callNode, fenv, rt) {
  const np = fn.params.length;
  const extra = args.slice(np);
  const nodes = callNode.arguments.slice(np);
  const types = nodes.map(a => a.vaPassType ?? defaultPromotion(decay(a.ctype)));   // nullptr は void *（ADR-032）
  const type = array(VA_SLOT, extra.length);
  const box = makeStorage(type, 'zero', rt.alloc.meta(type, 'stack', '...'));
  extra.forEach((v, i) => { box[i] = nodes[i].vaPassType ? null : v; });
  box.__c.types = types;
  fenv.define('...', box);
  fenv.blocks.push(box);
  fenv.types.set('...', type);
  // 変数のビューの型の欄：渡された値の型の並び（int, double, char *）
  fenv.frame.varTypes = { ...fenv.frame.varTypes, '...': types.map(t => typeName(t)).join(', ') };
}

/** 関数のスコープ（ブロックの中からたどる） */
function functionScope(env) {
  let f = env;
  while (f.kind !== 'function') f = f.parent;
  return f;
}

/** return・関数の終わり：va_start したのに va_end していない va_list があれば、未定義動作 */
function vaCheckEnded(env, rt, loc) {
  if (!rt.vaOpen?.size) return;
  const open = rt.vaOpen.get(functionScope(env));
  if (!open?.size) return;
  const [name] = open;
  throw new CRuntimeError('other', `va_start(${name}, …) で始めた ${name} を、va_end(${name}) で終えずに関数 ${env.fn.id.name} から戻ろうとしました（va_start と va_end は対にします）`,
    loc, `function '${env.fn.id.name}' returns without va_end on '${name}'`);
}

/** va_start(ap, n)・va_arg(ap, int)・va_end(ap)・va_copy(dst, src) */
function* vaCall(node, env, rt, d, cd) {
  const op = node.vaOp;
  rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name: op, params: [] }));
  const at = (a) => {   // va_list の変数のスコープと名前（va_list はローカル変数だけ。check.js）
    const s = scopeOf(a.name, env);
    return { s, name: a.name, get: () => s.bindings.get(a.name), set: (v) => s.bindings.set(a.name, v) };
  };
  const fenv = functionScope(env);
  const open = rt.vaOpen ??= new Map();
  const started = (v) => {
    const set = open.get(fenv);
    return !!set?.has(v.name);
  };
  const mark = (v, on) => {
    let set = open.get(fenv);
    if (!set) open.set(fenv, (set = new Set()));
    if (on) set.add(v.name); else set.delete(v.name);
    if (!set.size) open.delete(fenv);
  };
  const notStarted = (v) => new CRuntimeError('uninit', `va_list の ${v.name} を、va_start(${v.name}, …) で始める前（または va_end(${v.name}) で終えた後）に使いました`, node.loc,
    `va_list '${v.name}' used without va_start`);
  switch (op) {
    case 'va_start': {
      const v = at(node.arguments[0]);
      if (started(v)) {
        throw new CRuntimeError('other', `${v.name} は va_start で始めたままです。もう一度 va_start する前に va_end(${v.name}) で終えます`, node.loc,
          `va_start on '${v.name}' again without va_end`);
      }
      v.set(makePtr(fenv.bindings.get('...'), 0, VA_SLOT));
      mark(v, true);
      return undefined;
    }
    case 'va_end': {
      const v = at(node.arguments[0]);
      if (!started(v)) throw notStarted(v);
      v.set(UNINIT);
      mark(v, false);
      return undefined;
    }
    case 'va_copy': {
      const dst = at(node.arguments[0]), src = at(node.arguments[1]);
      if (!started(src)) throw notStarted(src);
      if (started(dst)) {
        throw new CRuntimeError('other', `${dst.name} は va_start か va_copy で始めたままです。va_copy で写す前に va_end(${dst.name}) で終えます`, node.loc,
          `va_copy to '${dst.name}' without va_end`);
      }
      dst.set(src.get());
      mark(dst, true);
      return undefined;
    }
    default: {   // va_arg
      const apNode = node.arguments[0];
      const v = at(apNode);
      if (!started(v)) throw notStarted(v);
      const p = v.get();
      rt.recorder.record(apNode, env, d, cd, () => p);
      const box = p.base, i = p.offset / VA_SLOT.size, want = node.ctype;
      if (i >= box.length) {
        throw new CRuntimeError('out-of-bounds', `va_arg で ${i + 1} 個目の値を読もうとしましたが、... に渡された値は ${box.length} 個です`, node.loc,
          `va_arg reads argument ${i + 1}, but only ${box.length} variadic argument${box.length === 1 ? ' was' : 's were'} passed`);
      }
      const have = box.__c.types[i];
      if (!vaCompatible(have, want, box[i])) {
        const up = defaultPromotion(want);   // unsigned char・unsigned short・_Bool は、... に渡すと int になる
        const why = up !== want ? `${typeName(want)} の値は ... に渡すと ${typeName(up)} になるので、va_arg には ${typeName(up)} を書きます` : '型が合わないと値が決まりません';
        throw new CRuntimeError('other', `... の ${i + 1} 個目に渡された値は ${typeName(have)} ですが、va_arg で ${typeName(want)} として読もうとしました（${why}）`, node.loc,
          `va_arg reads type '${gccTypeName(want)}', but argument ${i + 1} passed through '...' has type '${gccTypeName(have)}'`);
      }
      v.set(makePtr(box, (i + 1) * VA_SLOT.size, VA_SLOT));
      return convert(box[i], have, want, node.loc);
    }
  }
}

/**
 * va_arg で読める型か（C17 7.16.1.1）：同じ型（エンジンはポインタの指す先の const を型に持たないので、const の違いは見ない）、
 * 符号だけが違う同じ大きさの整数で値が両方に入るもの、void * と char *（signed char *・unsigned char *）の組
 */
function vaCompatible(have, want, v) {
  if (sameType(have, want)) return true;
  if (isPointer(have) && isPointer(want)) {
    const voidChar = (a, b) => a.to === T.void && isCharType(b.to);
    return voidChar(have, want) || voidChar(want, have);
  }
  if (isInteger(have) && isInteger(want) && have.rank === want.rank && have.signed !== want.signed) {
    const n = BigInt(numeric(v));
    const max = (1n << BigInt(have.size * 8 - 1)) - 1n;
    return n >= 0n && n <= max;
  }
  return false;
}

function* call(node, env, rt, d, cd) {
  if (node.excWhat) {   // e.what()：メッセージの文字の並び（書き換えられない）
    const e = yield rv(node.callee.object, env, rt, d, cd);
    rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name: 'what', params: [] }));
    if (!e.whatBox) {
      const type = array(T.char, e.msg.length + 1);
      e.whatBox = makeStorage(type, 'zero', rt.alloc.meta(type, 'rodata', null));
      e.msg.forEach((c, i) => { e.whatBox[i] = new CChar((c << 24) >> 24); });
      noteHeapWrite();
    }
    return makePtr(e.whatBox, 0, T.char);
  }
  if (node.vaOp) return (yield vaCall(node, env, rt, d, cd));   // va_start・va_arg・va_end・va_copy（ADR-031）
  if (node.manipCall) {   // setw(8)・setprecision(2)・setfill('*')（ADR-052）：書式の操作子の値を作る。ストリームに << したときに効く
    rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name: node.manipCall, params: [] }));
    const a = node.arguments[0];
    const v = yield rv(a, env, rt, d, cd);
    if (node.manipCall === 'setfill') {
      const code = numeric(v) & 0xff;
      return makeManip('setfill', code, `setfill('${code >= 32 && code < 127 ? String.fromCharCode(code) : `\\x${code.toString(16).padStart(2, '0')}`}')`);
    }
    const n = Number(convert(v, decay(a.ctype), T.int, a.loc));
    return makeManip(node.manipCall, n, `${node.manipCall}(${n})`);
  }
  if (node.streamMethod) return (yield streamMethodCall(node, env, rt, d, cd));   // ss.str()・cout.precision(2)（ADR-052）
  if (node.assertOp) {   // assert(条件)（ADR-051）：成り立たなければ、本物と同じ所で止める（本物はメッセージを標準エラー出力に出して異常終了する）
    rt.recorder.record(node.callee, env, d, cd, () => ({ __type__: 'JSFunction', name: 'assert', params: [] }));
    if (node.assertOp.off) return undefined;   // NDEBUG：条件を評価しない
    const test = node.arguments[0];
    if (truthy((yield rv(test, env, rt, d, cd)), test.loc)) return undefined;
    const fn = functionScope(env).fn?.id?.name ?? 'main';
    throw new CRuntimeError('assert', `assert の条件 ${node.assertOp.text} が成り立ちませんでした（関数 ${fn}。本物のプログラムは、ここでメッセージを出して異常終了します）`, node.loc,
      `Assertion \`${node.assertOp.text}' failed.`);
  }
  if (node.mapMethod) return (yield mapCall(node, env, rt, d, cd));
  if (node.vectorMethod) return (yield vectorCall(node, env, rt, d, cd));
  if (node.smartMethod) return (yield smartCall(node, env, rt, d, cd));   // ADR-046
  if (node.syncMethod) return (yield syncCall(node, env, rt, d, cd));   // ADR-048
  if (node.cAtomic) return (yield cAtomicCall(node, env, rt, d, cd));   // C の <stdatomic.h>（ADR-048 段階 3）
  if (node.adapterMethod) return (yield adapterCall(node, env, rt, d, cd));   // ADR-034
  if (node.method) return (yield methodCallRt(node, env, rt, d, cd));
  if (node.stringMethod) return (yield stringCall(node, env, rt, d, cd));
  if (node.callee.cppFunc) return (yield cppFuncCall(node, env, rt, d, cd));
  const callee = node.callee;
  let name = callee.fnKey ?? callee.name;
  const builtin = callee.builtin;
  // 関数へのポインタを通した呼び出し：呼び出し先の式を評価して（その値が記録される）、指す関数を呼ぶ（Phase 6a）
  // ラムダ式の値（クロージャ）の呼び出しも、呼び出し先の式を評価する（Phase 6b）
  const ft = node.closureCall ? callee.ctype.fn : node.indirect ? (isPointer(callee.ctype) ? callee.ctype.to : callee.ctype) : callee.ctype;
  let closureValue = null;
  if (node.closureCall) closureValue = (yield rv(callee, env, rt, d, cd));
  else if (node.indirect) name = fnTarget((yield rv(callee, env, rt, d, cd)), node.loc).key;
  // 呼び出し先を、引数より先に呼び出しの最初の子として記録する（JavaVisualizer の ADR-003 追記）
  else rt.recorder.record(callee, env, d, cd, () => (builtin ? BUILTINS[builtin] : fnValue(name, rt)));
  const argTypes = node.arguments.map((a, i) => (i < ft.params.length ? ft.params[i] : defaultPromotion(decay(a.ctype))));
  const args = [];
  for (let i = 0; i < node.arguments.length; i++) {
    const a = node.arguments[i];
    if (isRef(argTypes[i])) { args.push((yield refTo(a, argTypes[i], env, rt, d, cd))); continue; }   // 参照の引数：呼び出し元の場所に結び付ける
    if (a.copyCtor && isStruct(argTypes[i])) { args.push((yield copyOf(a, argTypes[i], env, rt, d, cd))); continue; }   // 写すコンストラクタ（ADR-020）
    const v = yield rv(a, env, rt, d, cd);
    args.push(isStruct(argTypes[i]) ? v : convert(v, decay(a.ctype), argTypes[i], a.loc));
  }
  // 省いた引数（C++ の既定値）
  const defaults = node.defaultArgs ?? [];
  for (let k = 0; k < defaults.length; k++) {
    const e = defaults[k];
    const t = ft.params[node.arguments.length + k];
    args.push(isRef(t) ? (yield refTo(e, t, env, rt, d, cd)) : convert((yield rv(e, env, rt, d, cd)), decay(e.ctype), t, e.loc));
  }
  if (closureValue) return (yield callClosure(closureValue, args, rt, d, cd, node.loc, node));
  if (builtin === 'qsort' || builtin === 'bsearch') return (yield librarySearch(builtin, args, node, rt, d, cd));
  if (PTHREAD_FUNCS.has(builtin)) return (yield pthreadCall(builtin, args, node, rt));   // C の pthread（ADR-048 段階 3）
  if (builtin) {
    const ctx = {
      rt, loc: node.loc, node, argTypes,
      store: (p, t, v) => store(p, t, v, node.loc),
      load: (p, t) => load(p, t, node.loc),
      convert: (v, from, to) => convert(v, from, to, node.loc),
    };
    return BUILTINS[builtin](args, ctx);
  }
  const fn = rt.functions.get(name);
  if (!fn) {
    throw new CCompileError(`関数 ${name} は宣言だけで、定義（本体）がありません`, node.loc, `undefined reference to \`${name}'`);
  }
  const r = yield callFunction(fn, args, rt, d, cd, node.loc, node);
  if (node.tempDtor && !node.prvalueConsumed && isContainer(r)) (rt.temps ??= []).push(r);
  return r;
}

/** ユーザーの関数を呼ぶ */
export function* callFunction(fn, args, rt, depth, callDepth, loc, callNode = null, thisPtr = null, site = null, captures = null) {
  if (callDepth + 1 > MAX_CALL_DEPTH) {
    throw new CRuntimeError('stack-overflow',
      `関数の呼び出しが、このツールで扱える深さ（${MAX_CALL_DEPTH} 段）を超えました。再帰が止まっていないか確かめてください（止まる再帰なら、本物の処理系ではもっと深くまで動きます）`,
      loc, 'stack overflow');
  }
  const frame = { name: fn.id.name, loc: loc || { line: 0, column: 0 }, args: null, callId: 0, varTypes: {}, globalTypes: rt.globalTypes };
  // site：new[]・delete[] で要素ごとに同じ所から続けて呼ぶコンストラクタ・デストラクタの印（gdb との比較が 1 回にまとめる）
  if (site) frame.site = site;
  // static の変数を持つ関数：そのスコープ（呼び出しをまたいで残る）を親にし、フレームとして登録する（変数のビューで関数の変数に見える）
  const senv = fn.body.staticScope ?? null;
  const fenv = new CScope(senv ?? rt.global, 'function');
  fenv.frame = frame;
  // static の変数は、型の欄に static を付けて見せる（呼び出しをまたいで残る変数と分かるように。ADR-006）
  for (const [k, t] of fn.staticTypes ?? []) frame.varTypes[k] = `static ${typeName(t)}`;
  fenv.fn = fn;
  if (fn.owner && !fn.isStatic) {   // メンバー関数：this（呼んだオブジェクトを指すポインタ。ADR-009 の追記 5b。static のメンバー関数にはない）
    fenv.define('this', thisPtr);
    fenv.types.set('this', ptr(fn.owner));
    frame.varTypes.this = `${fn.owner.tag} *`;
  }
  // ラムダ式のキャプチャ（Phase 6b）：値のキャプチャはクロージャが持つコピー、参照のキャプチャは外の変数への参照
  if (captures) {
    frame.lambda = true;
    frame.captureNames = captures.map(c => c.name);
    for (const c of captures) {
      if (c.byRef) {
        declareVar(fenv, c.name, ref(c.type), rt, 'uninit');
        fenv.bindings.set(c.name, c.value);
        frame.varTypes[c.name] = `${typeName(c.type)} &`;
      } else {
        declareVar(fenv, c.name, c.type, rt, 'uninit');
        if (isStruct(c.type) || isArray(c.type) || isVector(c.type) || isMap(c.type)) assignAggregate(fenv.bindings.get(c.name), c.value);
        else fenv.bindings.set(c.name, copyValue(c.value));
      }
    }
  }
  fn.params.forEach((p, i) => {
    if (!p.name) return;   // 名前のない引数（operator++(int) の int。C++）：変数にしない
    declareVar(fenv, p.name, p.ctype, rt, 'uninit');
    if (isStruct(p.ctype) || isVector(p.ctype) || isMap(p.ctype)) assignAggregate(fenv.bindings.get(p.name), args[i]);
    else fenv.bindings.set(p.name, args[i]);
    if (isStruct(p.ctype) && p.ctype.cls && hasDtor(p.ctype)) fenv.dtors.push(fenv.bindings.get(p.name));   // 値渡しのオブジェクト
    if (ownsDtor(p.ctype)) fenv.dtors.push({ smartVar: p.name, scope: fenv, type: p.ctype, loc: p.loc ?? fn.loc });   // 値で受け取ったスマートポインタ（ADR-046）・vector（ADR-047）
    if (p.ctype.kind === 'promise' || p.ctype.kind === 'future') fenv.dtors.push({ syncVar: p.name, scope: fenv, type: p.ctype, loc: p.loc ?? fn.loc });   // 値で受け取った promise（段階 2）
  });
  if (fn.variadic) varargsBox(fn, args, callNode, fenv, rt);
  rt.callCount += 1;
  frame.args = args.map(a => cloneValue(a));
  frame.callId = rt.callCount;
  const recorder = rt.recorder;
  recorder.pushFrame(frame, senv ?? fenv);
  let result;
  // 一時的なオブジェクトの一覧は呼び出しごと（呼んだ側の文の一時的なオブジェクトを、呼ばれた側の文の終わりで壊さない）
  const savedTemps = rt.temps;
  rt.temps = [];
  if ((fn.isCtor || fn.isDtor) && thisPtr) setDynamic(thisPtr, fn.owner);   // 作っている・壊しているクラス（Phase 7）
  try {
    if (fn.isCtor) (yield initMembers(fn, fenv, thisPtr, rt, depth + 1, callDepth + 1));
    try {
      result = yield evaluate(fn.body, fenv, rt, depth, callDepth + 1);
      if (!(result instanceof ReturnSignal)) vaCheckEnded(fenv, rt, fn.bodyEnd ?? loc);   // 本体の終わりまで来た（ADR-031）
    } catch (e) {
      if (e instanceof CppThrow) (yield runDtors(fenv, rt, depth + 1, callDepth + 1, 'unwind'));   // 例外が関数を抜ける
      throw e;
    }
    yield runDtors(fenv, rt, depth + 1, callDepth + 1);   // ローカルのオブジェクトと値渡しの引数（作った逆の順）
    if (fn.isDtor) (yield destroyMembers(thisPtr, fn.owner, rt, depth + 1, callDepth + 1));
  } finally {
    rt.temps = savedTemps;
    recorder.popFrame();
    killScope(fenv);
  }
  if (result instanceof ReturnSignal) return result.value;
  if (isVoid(fn.returnType)) return undefined;
  if (fn.id.name === 'main') return 0;
  // 値を返さずに関数の終わりに来た。値を使うなら未定義動作
  if (callNode && !callNode.discarded) {
    throw new CRuntimeError('missing-return', `関数 ${fn.id.name} が、return で値を返さずに終わりました`, fn.bodyEnd ?? loc,
      `control reached end of non-void function '${fn.id.name}' and its value was used`);
  }
  return undefined;
}

/**
 * static の変数を持つブロックと、その宣言（文の中を深くたどる）。宣言には localStatic の印を付ける。
 * switch の case のすぐ下の static は、switch を囲むブロックのものとして扱う
 */
function staticBlocks(node, out = [], owner = null) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { for (const x of node) staticBlocks(x, out, owner); return out; }
  if (node.type === 'VariableDeclaration') {
    if (node.static && owner) {
      node.localStatic = true;
      let entry = out.find(x => x.block === owner);
      if (!entry) out.push(entry = { block: owner, decls: [] });
      entry.decls.push(node);
    }
    return out;
  }
  const inner = node.type === 'BlockStatement' ? node : owner;
  for (const k of ['body', 'consequent', 'alternate', 'cases', 'init']) if (node[k] && typeof node[k] === 'object') staticBlocks(node[k], out, inner);
  return out;
}

function* runProgram(node, env, rt, d, cd) {
  // 多重定義した関数（C++）は、引数の型を含めた鍵（check.js の addOverload）で引く
  for (const item of node.body) if (item.type === 'FunctionDeclaration') rt.functions.set(item.key ?? item.id.name, item);
  // グローバル変数（main の前に、0 で埋めてから初期化）
  for (const item of node.body) if (item.type === 'VariableDeclaration') (yield evaluate(item, rt.global, rt, d, cd));
  // 関数の中の static の変数（グローバル変数と同じく、main の前に 0 で埋めてから初期化する。見えるのはその関数の中だけ）
  for (const fn of rt.functions.values()) {
    fn.staticTypes = [];
    for (const { block, decls } of staticBlocks(fn.body)) {
      const senv = new CScope(rt.global, 'static');
      block.staticScope = senv;
      for (const decl of decls) {
        // 初期化はトレースに記録しない（本物も、プログラムの始まりに済んでいて、行として実行されない。初期化子は定数）
        rt.recorder.muted++;
        try { (yield evaluate(decl, senv, rt, d, cd)); } finally { rt.recorder.muted--; }
        for (const v of decl.declarations) fn.staticTypes.push([v.id.name, v.ctype]);
      }
    }
  }
  noteHeapWrite();   // 構文木に static の印を付けた（写しに構文木を含む値があれば、見え方が変わりうる）
  const main = rt.functions.get('main');
  const args = [];
  if (main.params.length >= 1) args.push(1);
  if (main.params.length >= 2) {
    const prog = { type: 'Literal', value: [...new TextEncoder().encode('./main')], isString: true };
    const av = makeStorage(array(ptr(T.char), 2), 'zero', rt.alloc.meta(array(ptr(T.char), 2), 'stack', 'argv'));
    av[0] = makePtr(stringBlock(prog, rt), 0, T.char);
    args.push(makePtr(av, 0, ptr(T.char)));
  }
  const code = yield callFunction(main, args, rt, d, cd, main.loc);
  yield runDtors(rt.global, rt, d, cd);   // グローバルのオブジェクト（main のあと、作った逆の順。C++）
  rt.exitCode = Number(BigInt.asUintN(8, BigInt(numeric(code ?? 0))));
  return undefined;
}

export { decodeBytes, numeric, BUILTIN_SIGS };
