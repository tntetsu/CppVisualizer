/**
 * memory.js — C のメモリのモデル（ADR-002）
 *
 * **オブジェクト単位のモデル**：変数・配列・malloc の 1 回ごとに 1 つの「箱」（ブロック）を作る。
 * ポインタは「箱＋ずれ（バイト）」。箱の中は型のとおりの木（配列は JS の配列、構造体はフィールドの表）で、
 * ずれと型から、指している要素を探す（locate）。範囲の外・解放後・スコープを抜けた後の使用を確実に見つけられる。
 *
 * 値の持ち方（スナップショットと画面のため、共通コアの deepClone で複製できる形）：
 * | C の値 | JS の値 |
 * |---|---|
 * | char・signed char・unsigned char | CChar（不変。画面で 'a' と書くため） |
 * | _Bool（bool） | JS の boolean |
 * | short・int・unsigned int | JS の number |
 * | long・unsigned long・long long | BigInt |
 * | float・double | JS の number（float は Math.fround で丸める） |
 * | ポインタ | CPtr { __type__: 'CPtr', base, offset, to }。ヌルポインタは null。vector の要素を指すものは region も持つ（ADR-050） |
 * | 配列 | JS の配列（__c に型・番号・置き場所） |
 * | 構造体 | { __type__: 'CStruct', __c, fields } |
 * | まだ値を入れていない | UNINIT |
 *
 * スカラーの変数（int x）は、スコープの束縛にそのまま値を置く（画面がそのまま読める）。&x は、変数を指す
 * CVarRef { __type__: 'CVarRef', scope, name } を箱にしたポインタ。配列・構造体の変数は、束縛に箱そのものを置く。
 */
import { CRuntimeError } from './errors.js';
import { noteHeapWrite } from './write-tracking.js';
import { cloneTree, attachTree, attachComparator } from './rbtree.js';
import { copyHt } from './hashtable.js';
import { vecChange } from './iterators.js';
import { T, isArray, isStruct, isInteger, isCharType, isFloating, isPointer, typeName, sameType, isVector, isMap, isBaseOf } from './types.js';

/** まだ値を入れていない（初期化していない）印。画面では ? */
class Uninit {
  toString() { return '?'; }
}
export const UNINIT = Object.freeze(new Uninit());

/** char の値（文字コード、-128〜127 または 0〜255）。画面で 'a' と書くため、ほかの整数と分けて持つ */
export class CChar {
  constructor(code) {
    this.code = code;
    Object.freeze(this);
  }
}

// ── 箱 ─────────────────────────────────────────────────────────────────────────

/**
 * 箱の番号と、見せかけのアドレス。本物のアドレスとは違う（%p の値は本物と比べない）。
 * スタックは上から下へ、ヒープは下から上へ。実行のたびに同じ値になる。
 */
export class Allocator {
  constructor() {
    this.nextId = 1;
    this.stackTop = 0x7ffc_0000_2000;
    this.heapTop = 0x5555_5555_92a0;
    this.staticTop = 0x5555_5555_8010;
    this.heapBlocks = [];
  }

  address(region, size) {
    if (region === 'stack') {
      this.stackTop -= Math.ceil(Math.max(size, 1) / 16) * 16;
      return this.stackTop;
    }
    if (region === 'heap') {
      const a = this.heapTop;
      this.heapTop += Math.ceil((size + 16) / 16) * 16;
      return a;
    }
    const a = this.staticTop;
    this.staticTop += Math.ceil(Math.max(size, 1) / 16) * 16;
    return a;
  }

  meta(type, region, name) {
    return { ctype: type, id: this.nextId++, region, name, addr: this.address(region, type.size), dead: false, freed: false };
  }
}

/**
 * 型 type の値を入れる場所（配列・構造体は箱、スカラーは値）を作る。
 * @param {'uninit'|'zero'} fill
 * @param {object|null} meta 一番外の箱の情報（Allocator.meta）。中の配列・構造体は型だけを持つ
 */
export function makeStorage(type, fill, meta = null) {
  if (isMap(type)) return { __type__: 'CppMap', __c: meta ?? { ctype: type }, items: [] };   // std::map：空
  if (isVector(type)) {   // std::vector：空の並び（ADR-009 の追記 5c）
    const v = [];
    v.__c = meta ?? { ctype: type };
    return v;
  }
  if (isArray(type)) {
    const arr = new Array(type.length);
    for (let i = 0; i < type.length; i++) arr[i] = makeStorage(type.of, fill);
    arr.__c = meta ?? { ctype: type };
    return arr;
  }
  if (isStruct(type)) {
    const fields = {};
    // std::pair は、宣言しただけでも first・second を 0 にする（値の初期化。ADR-033）
    for (const f of type.fields) fields[f.name] = makeStorage(f.type, type.stdPair ? 'zero' : fill);
    return { __type__: 'CStruct', __c: meta ?? { ctype: type }, fields };
  }
  if (type === T.string) return new CppString();   // std::string は、宣言しただけでも空の文字列（C++ のコンストラクタ）
  if (type.kind === 'smart') return null;   // unique_ptr・shared_ptr・weak_ptr は、宣言しただけでも空（ADR-046）
  if (type.kind === 'mutex') return makeMutex(null);   // クラスのフィールドの mutex（ADR-048。名前は使った式から付ける）
  if (type.kind === 'condvar') return makeCondVar(null);   // クラスのフィールドの condition_variable（段階 2）
  if (type.kind === 'future') return makeFutureLike('future', null);   // 空の future（段階 2）
  if (type.kind === 'promise') return makeFutureLike('promise', newSharedState());
  return fill === 'zero' ? zeroOf(type) : UNINIT;
}

/**
 * mutex の値（ADR-048）：{ __type__: 'CMutex', owner }（owner は持っているスレッドの名前。画面が見せる）。
 * スケジューラーの情報 { owner, waiters, name, view } は m（列挙しないので写さない）
 */
export function makeMutex(name) {
  const v = { __type__: 'CMutex', owner: null };
  Object.defineProperty(v, 'm', { value: { owner: null, waiters: [], name, view: v }, enumerable: false });
  return v;
}

/**
 * 段階 2（ADR-048 の追記）の値：{ __type__: 'CSync', kind, text }。kind は condition_variable・future・promise、text は画面が見せる文字列
 * （no waiters・waiting: thread 1、ready・waiting (thread 1)・deferred・no state、not set・set）。スケジューラーの情報は列挙しない
 */
export function makeCondVar(name) {
  const v = { __type__: 'CSync', kind: 'condition_variable', text: 'no waiters' };
  Object.defineProperty(v, 'cv', { value: { waiters: [], name, view: v, onChange: null }, enumerable: false });
  return v;
}

/**
 * future と promise が分け合う状態（共有の状態）。done：結果が入った、value・exc：値か例外（{ value, type }）、
 * task：結果を作る async のスレッド、deferred：launch::deferred の、まだ動かしていない本体、views：この状態を持つ future・promise の値
 */
export function newSharedState() {
  return { done: false, value: undefined, exc: null, task: null, deferred: null, waiters: [], retrieved: false, views: new Set() };
}

/** future・promise の見せる文字列 */
function futureText(kind, s) {
  if (!s) return 'no state';
  if (kind === 'promise') return s.done ? 'set' : 'not set';
  if (s.done) return s.exc ? 'ready (exception)' : 'ready';
  if (s.deferred) return 'deferred';
  return s.task ? `waiting (thread ${s.task.num})` : 'waiting';
}

/** future・promise の値（s は共有の状態。null なら空） */
export function makeFutureLike(kind, s) {
  const v = { __type__: 'CSync', kind, text: futureText(kind, s) };
  Object.defineProperty(v, 's', { value: s, writable: true, enumerable: false });
  s?.views.add(v);
  return v;
}

/** 共有の状態が変わった：持っている future・promise の見せる文字列を直す */
export function refreshState(s) {
  for (const v of s.views) {
    const t = futureText(v.kind, v.s);
    if (v.text !== t) { v.text = t; noteHeapWrite(); }
  }
}

/** future・promise を空にする（get の後・move の元・寿命の終わり） */
export function detachState(v) {
  v.s?.views.delete(v);
  v.s = null;
  if (v.text !== 'no state') { v.text = 'no state'; noteHeapWrite(); }
}

/** スカラーの型の 0 の値 */
export function zeroOf(type) {
  if (type.kind === 'atomic') return zeroOf(type.of);   // atomic<int>（ADR-048）
  if (type.kind === 'pthread') return { __type__: 'CThread', state: 'no thread' };   // 大域の pthread_t（まだ作っていない。ADR-048 段階 3）
  if (type === T.bool) return false;
  if (isCharType(type)) return new CChar(0);
  if (isInteger(type)) return type.size === 8 ? 0n : 0;
  if (isFloating(type)) return 0;
  return null;   // ポインタ（配列・構造体は makeStorage で 0 にする）
}

/** C++ の std::string の値（ADR-009 の追記 5a）。中身はバイトの列。変数には値として置き、写すときは copy() */
export class CppString {
  constructor(bytes = []) { this.__type__ = 'CppString'; this.bytes = bytes; }
  copy() { return new CppString([...this.bytes]); }
}
export const isCppString = (v) => v?.__type__ === 'CppString';
/** std::map の値（ADR-009 の追記 5c）：{ __type__: 'CppMap', __c, items: pair の構造体の並び（キーの順） } */
export const isCppMap = (v) => v?.__type__ === 'CppMap';
export function copyMap(v, meta = null) {
  const m = { __type__: 'CppMap', __c: meta ?? { ctype: v.__c.ctype }, items: v.items.map(p => copyAggregate(p)) };
  if (v.items.__rb) attachTree(m.items, cloneTree(v.items.__rb, m.items));   // 構造体のキーの map：木の形も写す（ADR-044）
  if (v.__ht) copyHt(m, v);   // unordered_map：バケツの数も写す（ADR-040）
  return m;
}
/** 写した値（配列・構造体・vector・string・map は中身を写す） */
export function copyValue(x) {
  return isContainer(x) ? copyAggregate(x) : isCppString(x) ? x.copy() : isCppMap(x) ? copyMap(x) : x;
}

export const isContainer = (v) => Array.isArray(v) ? !!v.__c : v?.__type__ === 'CStruct';
export const isPtr = (v) => v?.__type__ === 'CPtr';
export const isVarRef = (v) => v?.__type__ === 'CVarRef';

/** 配列・構造体の値を深く複製する（構造体の代入・値渡し）。meta は新しい箱のもの（null なら中身の型だけ） */
export function copyAggregate(v, meta = null) {
  if (Array.isArray(v)) {
    const arr = v.map(x => copyValue(x));
    arr.__c = meta ?? { ctype: v.__c.ctype };
    if (v.__rb) attachTree(arr, cloneTree(v.__rb, arr));   // 自分で書いた比べ方の set：木の形も写す（ADR-036）
    if (v.__cmp) attachComparator(arr, v.__cmp);   // 比べ方のラムダ式（ADR-037。キャプチャは値を書き換えないので同じものを持つ）
    if (v.__ht) copyHt(arr, v);   // unordered_set：バケツの数も写す（ADR-040）
    return arr;
  }
  const fields = {};
  for (const [k, x] of Object.entries(v.fields)) fields[k] = copyValue(x);
  return { __type__: 'CStruct', __c: meta ?? { ctype: v.__c.ctype }, fields };
}

/** 構造体・配列の中身を、別の同じ型の値の中身で置き換える（箱は同じまま） */
export function assignAggregate(dst, src) {
  noteHeapWrite();   // 中身を書き換える（write-tracking.js。台帳 XR-019）
  if (isCppMap(dst)) {
    dst.items = src.items.map(p => copyAggregate(p));
    if (src.items.__rb) attachTree(dst.items, cloneTree(src.items.__rb, dst.items));   // 構造体のキーの map：木の形も写す（ADR-044）
    copyHt(dst, src);
    return;
  }   // std::map の代入（unordered_map はバケツの数も。ADR-040）
  if (Array.isArray(dst) && isVector(dst.__c?.ctype)) {   // std::vector の代入：要素の数も変わる。中身を写す
    const items = src.map(x => copyValue(x));
    if (dst.__c?.ctype?.kind === 'vector') vecChange(dst, 0, items.length, '代入');   // v = w：前のイテレーターはすべて使えなくなる（ADR-038）
    dst.length = 0;
    dst.push(...items);
    if (src.__rb) attachTree(dst, cloneTree(src.__rb, dst)); else if (dst.__rb) dst.__rb = null;   // set の木の形（ADR-036）
    if (dst.__ids) dst.__ids = null;   // multiset：代入の前のイテレーターは使えない（印を捨てる。ADR-042）
    if (src.__cmp) attachComparator(dst, src.__cmp);   // 比べ方のラムダ式（ADR-037）
    copyHt(dst, src);   // unordered_set のバケツの数（ADR-040）
    return;
  }
  if (Array.isArray(dst)) {
    for (let i = 0; i < dst.length; i++) {
      if (isContainer(dst[i])) assignAggregate(dst[i], src[i]); else dst[i] = copyValue(src[i]);
    }
    return;
  }
  // 派生クラスの値を基底クラスへ写す（基底クラスのフィールドだけ）・基底クラスの値を派生クラスの基底の部分へ写す（Phase 7）
  for (const k of Object.keys(dst.fields)) {
    if (!(k in src.fields)) continue;
    if (isContainer(dst.fields[k])) assignAggregate(dst.fields[k], src.fields[k]); else dst.fields[k] = copyValue(src.fields[k]);
  }
}

// ── ポインタ ───────────────────────────────────────────────────────────────────

export function makePtr(base, offset, to) {
  const p = { __type__: 'CPtr', base, offset, to };
  const n = regionCount(base);
  if (n) p.region = n;
  return p;
}

/**
 * ポインタ p から作るポインタ（p + 1・p->x・参照の結び付け・型の変換）。delta はバイト。vector の要素を指すポインタは、
 * p を取ったときの領域の番号を引き継ぐ（makePtr で作り直すと、古いポインタが使えるように見えてしまう。ADR-050）
 */
export function movePtr(p, delta, to) {
  const q = { __type__: 'CPtr', base: p.base, offset: p.offset + delta, to };
  if (p.region) q.region = p.region;
  return q;
}

// ── vector の領域の番号（ADR-050） ──────────────────────────────────────────

/**
 * vector が領域を取り直した回数（ADR-050）。要素を指すポインタ・参照は、取ったときの回数を region に持つ（0 なら書かない）。
 * 出来事は __c.regions に順に残す（{ why } は取り直した操作、{ swap } は swap）。記録の写しは、その時点の数を regionCount に持つ
 * （regions の並びは写しどうしで共有しているので、あとの出来事まで入っている）
 */
export function regionCount(base) {
  const c = base?.__c;
  return c ? c.regionCount ?? c.regions?.length ?? 0 : 0;
}

/** vector が領域を取り直した（iterators.js の vecChange・vecReserve） */
export function noteRegion(c, event) {
  (c.regions ?? (c.regions = [])).push(event);
}

/** ポインタが vector の要素を指し、取ったあとに領域が取り直されていれば、その最初の出来事。使えるなら null（vector 全体を指すものは使える） */
export function staleRegion(p) {
  if (!isPtr(p) || !Array.isArray(p.base) || p.base.__c?.ctype?.kind !== 'vector') return null;
  const at = p.region ?? 0;
  if (at === regionCount(p.base) || (p.offset === 0 && sameType(p.base.__c.ctype, p.to))) return null;
  return p.base.__c.regions[at];
}

/** 式 v[i]・v.back().x の場所を求めたあとに右辺を評価した：本物（C++17）は右辺が先なので、いまの領域の場所にする（ADR-050） */
export function refreshRegion(p) {
  return regionCount(p.base) === (p.region ?? 0) ? p : makePtr(p.base, p.offset, p.to);
}

/** 領域を取り直す前の要素を、ポインタ・参照で使おうとした */
function checkRegion(p, loc, writing) {
  const h = staleRegion(p);
  if (!h) return;
  if (h.swap) {
    throw new CRuntimeError('unsupported', 'swap の前に取った、vector の要素を指すポインタ・参照を、swap のあとに使うことは、まだ対応していません（swap のあとで取り直します）', loc,
      'using a pointer or reference to a vector element taken before swap is not supported yet');
  }
  throw new CRuntimeError('use-after-free', `使えなくなったポインタ・参照で、vector の要素を${writing ? '書き換えよう' : '読もう'}としました（${h.why} で vector の領域を取り直したので、その前に取った要素へのポインタ・参照は、解放された古い領域を指しています。もう一度 &v[0] などで取り直します）`, loc,
    `heap-use-after-free: ${writing ? 'WRITE' : 'READ'} of freed memory`);
}

/** 変数を指す箱（&x の x）。scope.refs に 1 つだけ作る（同じ変数を指すポインタは同じ箱を指す） */
export function varRef(scope, name, type, alloc) {
  let r = scope.refs.get(name);
  if (!r) {
    // frameId：変数のある関数の呼び出しの番号（グローバル変数は null）。画面が、矢印の先の変数の行を探すのに使う
    r = { __type__: 'CVarRef', scope, name, ctype: type, addr: alloc.address('stack', type.size), id: alloc.nextId++, frameId: scope.frame?.callId ?? null };
    scope.refs.set(name, r);
  }
  return r;
}

/** 箱の名前（エラーの説明に使う） */
function blockName(base) {
  if (isVarRef(base)) return `変数 ${base.name}`;
  const m = base.__c;
  if (m.region === 'heap') return 'malloc で確保した領域';
  if (m.region === 'rodata') return '文字列リテラル';
  return m.name ? `配列 ${m.name}` : '配列';
}

/**
 * 数から作ったポインタ（(void *)(intptr_t)1。ADR-048 段階 3：pthread の引数・戻り値の書き方）が指す、アドレス 0 の見せかけの箱。
 * ポインタの offset が数そのもの。%p・比べる演算・(intptr_t)p で数に戻すことはでき、指す先を使うと未定義動作として止める
 */
export const INT_BLOCK = Object.freeze({ __type__: 'CIntBlock', __c: Object.freeze({ addr: 0, region: 'int', ctype: null }) });
/** 記録は値を写して残すので、写した箱も見分けられるよう、物でなく印（__type__）で見る */
const isIntBlock = (b) => b?.__type__ === 'CIntBlock';
export const isIntPtr = (p) => isPtr(p) && isIntBlock(p.base);

/** 箱の見せかけのアドレス */
export function blockAddr(base) {
  return isVarRef(base) ? base.addr : base.__c.addr;
}

/** ポインタのアドレス（%p・比べる演算） */
export function ptrAddr(p) {
  return p === null ? 0 : blockAddr(p.base) + p.offset;
}

/** 箱がまだ使えるか（解放・スコープの終わりを調べる） */
function checkAlive(base, loc, writing) {
  if (isIntBlock(base)) {
    throw new CRuntimeError('other', `数から作ったアドレスの先を${writing ? '書き換えよう' : '読もう'}としました（変数や malloc の領域を指していないので、指す先がありません。未定義動作です）`, loc,
      `SEGV on unknown address (${writing ? 'WRITE' : 'READ'} through a pointer made from an integer)`);
  }
  if (isVarRef(base)) {
    if (base.scope.dead) {
      throw new CRuntimeError('dangling', `関数・ブロックが終わって、なくなった変数 ${base.name} を、ポインタを通して${writing ? '書き換えよう' : '読もう'}としました`, loc,
        `stack-use-after-return: ${writing ? 'WRITE' : 'READ'} of variable '${base.name}' after its scope ended`);
    }
    return;
  }
  const m = base.__c;
  if (m.freed) {
    throw new CRuntimeError('use-after-free', `${m.owner ? `${m.owner}_ptr が` : 'free で'}解放した領域を${writing ? '書き換えよう' : '読もう'}としました（解放したあとは使えません）`, loc,
      `heap-use-after-free: ${writing ? 'WRITE' : 'READ'} of freed memory`);
  }
  if (m.dead) {
    throw new CRuntimeError('dangling', `関数・ブロックが終わって、なくなった${blockName(base)}を、ポインタを通して${writing ? '書き換えよう' : '読もう'}としました`, loc,
      `stack-use-after-return: ${writing ? 'WRITE' : 'READ'} of '${m.name}' after its scope ended`);
  }
  if (m.region === 'rodata' && writing) {
    throw new CRuntimeError('other', '文字列リテラル（"…"）の中身は書き換えられません（char s[] = "…" の配列にすると書き換えられます）', loc,
      'attempt to write to a string literal (read-only memory)');
  }
}

/** 同じ大きさの整数どうし（int と unsigned int）は、同じ場所を読み書きしてよい */
function compatible(have, want) {
  if (sameType(have, want)) return true;
  if (isStruct(have) && isStruct(want) && isBaseOf(want, have)) return true;   // 派生クラスのオブジェクトを、基底クラスとして読み書きする（Phase 7）
  if (isInteger(have) && isInteger(want) && have.size === want.size) return true;
  if (isPointer(have) && isPointer(want)) return true;
  return false;
}

/**
 * ポインタ p が指す、型 want の場所（左辺値）を探す。
 * @returns {{ get: () => any, set: (v: any) => void, type, where: string }}
 */
export function locate(p, want, loc, { writing = false } = {}) {
  if (p === null) {
    throw new CRuntimeError('null', 'ヌルポインタ（NULL）が指す先を使おうとしました（どこも指していないポインタです）', loc,
      'SEGV on unknown address 0x000000000000 (null pointer dereference)');
  }
  if (p === UNINIT) {
    throw new CRuntimeError('uninit', '値を入れていないポインタが指す先を使おうとしました', loc, 'use of uninitialized pointer');
  }
  const base = p.base;
  if (isCppString(base)) return stringElement(base, p.offset, loc, writing);
  checkAlive(base, loc, writing);
  checkRegion(p, loc, writing);
  if (isCppMap(base)) {   // m[k]・範囲 for の要素（ADR-009 の追記 5c）：要素（pair）の並びの中
    const pt = base.__c.ctype.pair;
    if (p.offset === 0 && compatible(base.__c.ctype, want)) return { get: () => base, set: (v) => assignAggregate(base, v), type: base.__c.ctype, where: base.__c.name ?? '' };
    const i = Math.floor(p.offset / pt.size);
    if (i < 0 || i >= base.items.length) throw new CRuntimeError('out-of-bounds', 'map の要素の外を使おうとしました', loc, 'invalid std::map element');
    return child(base, base.items, i, pt, p.offset - i * pt.size, want, loc, writing, `${base.__c.name ?? ''}[${i}]`);
  }
  if (isVarRef(base)) {
    if (p.offset === 0 && !compatible(base.ctype, want)) throw punning(base.ctype, want, loc, writing);
    if (p.offset !== 0 || !compatible(base.ctype, want)) outOfRange(base, p.offset, want, loc, writing);
    const scope = base.scope;
    return { get: () => scope.bindings.get(base.name), set: (v) => scope.bindings.set(base.name, v), type: base.ctype, where: base.name };
  }
  return descend(base, base, base.__c.ctype, p.offset, want, loc, writing, base.__c.name ?? '');
}

/**
 * std::string の i 番目の文字（s[i]。ADR-009 の追記 5a）。s[s.size()] を読むと '\0'（C++11 から決まっている）。
 * それより外・s[s.size()] への書き込みは未定義動作
 */
function stringElement(s, i, loc, writing) {
  const len = s.bytes.length;
  if (i < 0 || i > len || (writing && i === len)) {
    throw new CRuntimeError('out-of-bounds', `文字列の範囲の外（添字 ${i}）を${writing ? '書き換えよう' : '読もう'}としました。添字は 0 から ${len - 1} までです`, loc,
      `index ${i} out of range for std::string of size ${len}`);
  }
  return {
    get: () => new CChar(i === len ? 0 : (s.bytes[i] << 24) >> 24),
    set: (v) => { noteHeapWrite(); s.bytes[i] = (v instanceof CChar ? v.code : Number(v)) & 0xff; },
    type: T.char, where: `[${i}]`,
  };
}

function descend(block, obj, type, off, want, loc, writing, path) {
  if (off === 0 && compatible(type, want) && (isArray(type) || isStruct(type) || isVector(type))) {
    return { get: () => obj, set: (v) => assignAggregate(obj, v), type, where: path };
  }
  if (isVector(type)) {   // v[i]（ADR-009 の追記 5c）：範囲の外は未定義動作
    const es = Math.max(type.of.size, 1);
    const lo = obj.__c?.lo ?? 0;   // deque の先頭の動かない番号（ADR-043。iterators.js の dqLo）
    const i = Math.floor(off / es) - lo;
    if (i < 0 || i >= obj.length) {
      const kind = type.deque ? 'deque' : 'vector';
      throw new CRuntimeError('out-of-bounds', `${kind} の範囲の外（添字 ${i}）を${writing ? '書き換えよう' : '読もう'}としました。要素は ${obj.length} 個（添字は 0 から ${obj.length - 1} まで）です${type.deque ? '（pop_front・pop_back・erase で消した要素を指す参照・ポインタも、ここで止まります）' : ''}`, loc,
        `index ${i} out of bounds for std::${kind} of size ${obj.length}`);
    }
    return child(block, obj, i, type.of, off - (i + lo) * es, want, loc, writing, `${path}[${i}]`);
  }
  if (isArray(type)) {
    const es = type.of.size;
    const i = Math.floor(off / es);
    if (i < 0 || i >= type.length) outOfRange(block, off, want, loc, writing, { index: i, length: type.length, type, path });
    // 比べ方に渡したキーの箱（interpreter.js の boxPlace）は、引数の変数の名前だけにする（b.y。ADR-044 の追記）
    return child(block, obj, i, type.of, off - i * es, want, loc, writing, obj === block && block.__c?.keyBox ? path : `${path}[${i}]`);
  }
  if (isStruct(type)) {
    const f = type.fields.find(x => x.offset <= off && off < x.offset + x.type.size);
    if (!f) outOfRange(block, off, want, loc, writing);
    return child(block, obj.fields, f.name, f.type, off - f.offset, want, loc, writing, `${path}.${f.name}`);
  }
  outOfRange(block, off, want, loc, writing);
}

function child(block, holder, key, type, off, want, loc, writing, path) {
  if (isArray(type) || isStruct(type) || isVector(type)) return descend(block, holder[key], type, off, want, loc, writing, path);
  if (off !== 0 || !compatible(type, want)) throw punning(type, want, loc, writing);
  return { get: () => holder[key], set: (v) => { noteHeapWrite(block); holder[key] = v; }, type, where: path };
}

/** 型の違うポインタを通した読み書き（char * で int のバイトを読むなど。まだ対応していない） */
function punning(type, want, loc, writing) {
  return new CRuntimeError('unsupported', `${typeName(type)} の場所を、${typeName(want)} として${writing ? '書き換えよう' : '読もう'}としました（型の違うポインタを通した読み書きは、まだ対応していません）`, loc,
    `access to an object of type '${typeName(type)}' through a pointer to '${typeName(want)}' is not supported`);
}

/** 範囲の外の読み書き（未定義動作） */
function outOfRange(block, off, want, loc, writing, info = null) {
  const verb = writing ? '書き込もう' : '読もう';
  if (info && isArray(info.type)) {
    const name = info.path || blockName(block);
    throw new CRuntimeError('out-of-bounds',
      `${name.startsWith('配列') || name.startsWith('malloc') ? name : `配列 ${name}`} の範囲の外（添字 ${info.index}）を${verb}としました。添字は 0 から ${info.length - 1} までです`, loc,
      `index ${info.index} out of bounds for type '${typeName(info.type)}'`);
  }
  throw new CRuntimeError('out-of-bounds', `${blockName(block)} の範囲の外を${verb}としました`, loc,
    `${writing ? 'WRITE' : 'READ'} of size ${want.size} out of bounds of ${blockName(block) === '変数' ? 'variable' : 'object'} (offset ${off})`);
}

/** 文字列（char の並び）を '\0' まで読む（%s・strlen など） */
export function readCString(p, loc, max = Infinity) {
  const codes = [];
  // max：読む文字の数の上限（printf の %.3s・strncpy・strncmp は、そこまでに \0 がなくてもよい。台帳 XR-070）
  for (let i = 0; i < max; i++) {
    const lv = locate(i === 0 ? p : movePtr(p, i, T.char), T.char, loc);
    const v = lv.get();
    if (v === UNINIT) {
      throw new CRuntimeError('uninit', '文字列の中に、値を入れていない文字があります（文字列の終わりの \\0 がないかもしれません）', loc,
        'use of uninitialized value in string');
    }
    const c = v.code;
    if (c === 0) return codes;
    codes.push(c & 0xff);
  }
  return codes;
}

/** バイトの列（UTF-8）→ JS の文字列 */
export function decodeBytes(codes) {
  return new TextDecoder('utf-8').decode(new Uint8Array(codes));
}

/**
 * ポインタが指す先（画面の矢印の先）。スナップショットの複製の上で使う（例外を投げない）。
 * - 変数を指す：{ variable: name, frameId }
 * - 配列の要素・構造体のフィールドを指す：{ target: その要素を持つ箱, key: 添字かフィールド名 }。要素が配列・構造体なら
 *   { target: その要素の箱, key: null }
 * - 箱の全体・範囲の外（a + 5 など）を指す：{ target: 一番外の箱, key: null }
 * @returns {{ variable?: string, frameId?: number|null, target?: object, key?: string|number|null, path: string }|null}
 */
export function pointee(p) {
  if (!isPtr(p)) return null;
  const base = p.base;
  if (isIntBlock(base)) return { target: null, key: null, path: '', intAddr: p.offset };   // 数から作ったポインタ（ADR-048 段階 3）
  // std::string の中の文字・std::map の要素を指すポインタ：箱としては描かない
  if (isCppString(base) || isCppMap(base)) return { target: null, key: null, path: `[${p.offset}]` };
  if (isVarRef(base)) {
    const size = Math.max(p.to.size, 1);
    return { variable: base.name, frameId: base.frameId ?? null, path: p.offset === 0 ? '' : ` + ${p.offset / size}` };
  }
  let obj = base, type = base.__c.ctype, off = p.offset, path = '';
  for (;;) {
    // 基底クラスへのポインタが派生クラスのオブジェクトを指す（Animal *p = &dog。Phase 7）：オブジェクト全体を指す
    if (off === 0 && (sameType(type, p.to) || (isStruct(type) && isBaseOf(p.to, type)))) return { target: obj, key: null, path };
    if (isArray(type)) {
      const es = Math.max(type.of.size, 1);
      const i = Math.floor(off / es);
      // 配列のちょうど 1 つ先（ループの終わりの p < &m[1][3]）で、指す型が要素より小さいときは、最後の要素の中で 1 つ先と書く
      // （&m[2] と書くと、行を指すポインタに見える。ADR-006）
      if (i === type.length && off === i * es && type.length > 0 && !sameType(type.of, p.to) && isArray(type.of)) {
        obj = obj[type.length - 1]; type = type.of; off -= (i - 1) * es; path += `[${i - 1}]`;
        continue;
      }
      if (i < 0 || i >= type.length) return { target: base, key: null, path: `${path}[${i}]`, outside: true };
      // void *（qsort が比べ方の関数に渡す要素の場所。Phase 6a）：要素の始まりなら、要素の中へ下りずに要素を指す（&s[0]。&s[0].name[0] でなく）
      if (p.to.kind === 'void' && off === i * es) return { target: obj, key: i, path: `${path}[${i}]` };
      if (isArray(type.of) || isStruct(type.of)) {
        obj = obj[i]; type = type.of; off -= i * es; path += `[${i}]`;
        continue;
      }
      return { target: obj, key: i, path: `${path}[${i}]` };
    }
    if (isVector(type)) {   // vector・set の要素（&v[1]・v.begin() + 1。ADR-038）：その要素のマス。end() はちょうど 1 つ先
      const es = Math.max(type.of.size, 1);
      const lo = obj.__c?.lo ?? 0;   // deque の先頭の動かない番号（ADR-043）
      const i = Math.floor(off / es) - lo;
      if (i < 0 || i >= obj.length) return { target: obj, key: null, path: `${path}[${i}]`, outside: true };
      if (isArray(type.of) || isStruct(type.of) || isVector(type.of)) {
        obj = obj[i]; type = type.of; off -= (i + lo) * es; path += `[${i}]`;
        continue;
      }
      return { target: obj, key: i, path: path + `[${i}]` };
    }
    if (isStruct(type)) {
      const f = type.fields.find(x => x.offset <= off && off < x.offset + x.type.size);
      if (!f) return { target: base, key: null, path, outside: true };
      if (isArray(f.type) || isStruct(f.type)) {
        obj = obj.fields[f.name]; type = f.type; off -= f.offset; path += `.${f.name}`;
        continue;
      }
      return { target: obj, key: f.name, path: `${path}.${f.name}` };
    }
    return { target: base, key: null, path };
  }
}

// ── バイトの範囲（memset・memcpy） ───────────────────────────────────────────

/** 型の中のスカラー（int・double・ポインタなど）を、先頭からのバイトの位置とともに並べる（構造体のすき間は入らない） */
function scalarLeaves(type, base = 0, out = []) {
  if (isArray(type)) for (let i = 0; i < type.length; i++) scalarLeaves(type.of, base + i * type.of.size, out);
  else if (isStruct(type)) for (const f of type.fields) scalarLeaves(f.type, base + f.offset, out);
  else out.push({ off: base, type });
  return out;
}

/**
 * ポインタ p から n バイトの範囲に入るスカラーの場所（memset・memcpy が使う）。
 * 範囲が箱の外に出たら範囲の外の未定義動作、スカラーの途中で切れたら「まだ対応していません」。
 * @param {string} fn 関数の名前（説明に使う）
 * @returns {{ rel: number, type, ref: { get, set } }[]} rel は p からのバイトの位置
 */
export function scalarRange(p, n, loc, { writing, fn }) {
  if (n === 0) return [];
  // NULL・値のないポインタ・解放後などは locate と同じ説明にする
  if (p === null || p === UNINIT) locate(p, T.uchar, loc, { writing });
  const base = p.base;
  checkAlive(base, loc, writing);
  checkRegion(p, loc, writing);
  const type = isVarRef(base) ? base.ctype : base.__c.ctype;
  const what = isVarRef(base) ? `変数 ${base.name}` : base.__c.region === 'heap' ? 'malloc で確保した領域' : base.__c.region === 'rodata' ? '文字列リテラル' : `${isStruct(type) ? '構造体' : '配列'} ${base.__c.name ?? ''}`.trim();
  if (p.offset < 0 || p.offset + n > type.size) {
    throw new CRuntimeError('out-of-bounds', `${fn} で、${what}（${type.size} バイト）の範囲の外まで${writing ? '書き込もう' : '読もう'}としました（${p.offset} バイト目から ${n} バイト）`, loc,
      `${fn}-param-overflow: ${writing ? 'WRITE' : 'READ'} of size ${n} out of bounds of object of size ${type.size} (offset ${p.offset})`);
  }
  const out = [];
  for (const leaf of scalarLeaves(type)) {
    const end = leaf.off + leaf.type.size;
    if (end <= p.offset || leaf.off >= p.offset + n) continue;
    if (leaf.off < p.offset || end > p.offset + n) {
      throw new CRuntimeError('unsupported', `${fn} の範囲が、${typeName(leaf.type)} の値の途中で切れています（値の途中までの ${fn} は、まだ対応していません）`, loc,
        `${fn} over part of an object of type '${typeName(leaf.type)}' is not supported`);
    }
    out.push({ rel: leaf.off - p.offset, type: leaf.type, ref: locate(makePtr(base, leaf.off, leaf.type), leaf.type, loc, { writing }) });
  }
  return out;
}

/** 2 つの範囲が同じ箱の中で重なるか（memcpy の未定義動作） */
export function rangesOverlap(a, b, n) {
  return n > 0 && a !== null && b !== null && a.base === b.base && a.offset < b.offset + n && b.offset < a.offset + n;
}

/** 1 バイト b を並べた、型 type の値（memset） */
export function repeatedByte(b, type) {
  if (isCharType(type)) return new CChar(type.signed ? (b << 24) >> 24 : b);
  if (type === T.bool) return b === 0 ? false : b === 1 ? true : null;
  if (isInteger(type)) {
    let v = 0n;
    for (let i = 0; i < type.size; i++) v = (v << 8n) | BigInt(b);
    v = type.signed ? BigInt.asIntN(type.size * 8, v) : BigInt.asUintN(type.size * 8, v);
    return type.size === 8 ? v : Number(v);
  }
  if (isFloating(type)) {
    const dv = new DataView(new ArrayBuffer(type.size));
    for (let i = 0; i < type.size; i++) dv.setUint8(i, b);
    return type.size === 4 ? dv.getFloat32(0) : dv.getFloat64(0);
  }
  // 残りはポインタ（scalarLeaves が返すスカラーは、整数・小数・ポインタだけ）。0 のバイトだけを NULL にする
  return b === 0 ? null : undefined;
}
