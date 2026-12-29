/**
 * types.js — C の型（ADR-002）
 *
 * 型の大きさと並び（アラインメント）は x86-64 の Linux の gcc と同じ LP64：
 * char 1・short 2・int 4・long 8・long long 8・ポインタ 8・float 4・double 8。char は符号付き。
 * これで sizeof・構造体の大きさ（パディング）を本物と比べられる。
 *
 * 型のオブジェクトは不変（作ったあとは変えない。構造体は定義が済むまで fields を足す）。クラスのインスタンスで、
 * `__type__` を持たないので、共通コアの deepClone は複製せずに参照を保つ。
 */

export class CType {
  constructor(kind, props = {}) {
    this.kind = kind;
    Object.assign(this, props);
  }

  /**
   * JSON にするときは型の名前（struct Node の中の struct Node * のように、型は循環しうる）。
   * 画面は変数の値を JSON にして変わったかを比べるので、ポインタの値が JSON にできないと、いつも「変わった」になる
   */
  toJSON() {
    return typeName(this);
  }
}

const INT_INFO = {
  //          size signed rank
  bool:      [1, false, 0],
  char:      [1, true, 1],
  schar:     [1, true, 1],
  uchar:     [1, false, 1],
  short:     [2, true, 2],
  ushort:    [2, false, 2],
  int:       [4, true, 3],
  uint:      [4, false, 3],
  long:      [8, true, 4],
  ulong:     [8, false, 4],
  llong:     [8, true, 5],
  ullong:    [8, false, 5],
};
const INT_NAMES = {
  bool: '_Bool', char: 'char', schar: 'signed char', uchar: 'unsigned char', short: 'short', ushort: 'unsigned short',
  int: 'int', uint: 'unsigned int', long: 'long', ulong: 'unsigned long', llong: 'long long', ullong: 'unsigned long long',
};

/** 基本の型（同じ種類は同じオブジェクト） */
export const T = {};
for (const [k, [size, signed, rank]] of Object.entries(INT_INFO)) {
  T[k] = Object.freeze(new CType(k, { size, align: size, signed, rank, integer: true, name: INT_NAMES[k] }));
}
T.float = Object.freeze(new CType('float', { size: 4, align: 4, floating: true, name: 'float' }));
T.double = Object.freeze(new CType('double', { size: 8, align: 8, floating: true, name: 'double' }));
T.void = Object.freeze(new CType('void', { size: 1, align: 1, name: 'void' }));
// C++ の入出力のストリーム（ADR-009）：cout・cerr は ostream、cin は istream、endl は書き方の指定（manipulator）
T.ostream = Object.freeze(new CType('stream', { size: 8, align: 8, name: 'std::ostream', dir: 'out' }));
T.istream = Object.freeze(new CType('stream', { size: 8, align: 8, name: 'std::istream', dir: 'in' }));
T.manip = Object.freeze(new CType('manip', { size: 8, align: 8, name: 'std::ostream& (*)(std::ostream&)' }));
export const isStream = (t) => t?.kind === 'stream';
// 文字列のストリーム（<sstream>。ADR-052）：stringstream は読み書き、ostringstream は書くだけ、istringstream は読むだけ。
// 大きさは libstdc++（x86-64）と同じ。値は変数の箱にじかに置くストリームの値（iostream.js の makeStringStream）
T.stringstream = Object.freeze(new CType('stream', { size: 392, align: 8, name: 'stringstream', dir: 'both', sstream: true }));
T.ostringstream = Object.freeze(new CType('stream', { size: 376, align: 8, name: 'ostringstream', dir: 'out', sstream: true }));
T.istringstream = Object.freeze(new CType('stream', { size: 384, align: 8, name: 'istringstream', dir: 'in', sstream: true }));
/** 書けるストリームか（cout・cerr・ostream &・ostringstream・stringstream） */
export const streamWrites = (t) => isStream(t) && t.dir !== 'in';
/** 読めるストリームか（cin・istream &・istringstream・stringstream） */
export const streamReads = (t) => isStream(t) && t.dir !== 'out';
/** ストリーム from を、to の参照（ostream &・istream &・同じ型）に結び付けられるか */
export const streamFits = (from, to) => isStream(from) && isStream(to) && (from === to || (to === T.ostream && streamWrites(from)) || (to === T.istream && streamReads(from)));
// C の可変長引数（<stdarg.h>。ADR-031）：va_list は、大きさが x86-64 の gcc と同じ 24 バイトの、中の見えない型。
// 値は、呼ばれた関数のフレームの ... の箱（VA_SLOT の配列）の、次に読む要素を指すポインタ
T.valist = Object.freeze(new CType('valist', { size: 24, align: 8, name: 'va_list' }));
/** ... の箱の要素（渡された 1 つの引数。型は箱の __c.types に要素ごとに持つ） */
export const VA_SLOT = Object.freeze(new CType('vaslot', { size: 8, align: 8, name: '...' }));
/** 型の中に va_list があるか（va_list はローカル変数にだけ使える。ADR-031） */
export function hasValist(t, seen = new Set()) {
  while (t && (t.kind === 'ptr' || t.kind === 'array')) t = t.to ?? t.of;
  if (t === T.valist) return true;
  if (t?.kind !== 'struct' || seen.has(t)) return false;   // struct Node { struct Node *next; }：同じ構造体は 1 度だけ
  seen.add(t);
  return (t.fields ?? []).some(f => hasValist(f.type, seen));
}
// C++ の std::string（ADR-009 の追記 5a）：値の型（写すと中身も写る）。大きさは libstdc++ と同じ 32 バイト
T.string = Object.freeze(new CType('string', { size: 32, align: 8, name: 'string' }));
export const isStringType = (t) => t === T.string;
// C++ の auto（初期化子の型から決める。ADR-009 の追記 5a）。静的な検査が決めた型に置き換える
T.auto = Object.freeze(new CType('auto', { size: 0, align: 1, name: 'auto' }));
// スレッド（ADR-048 段階 1）：std::thread・std::mutex・lock_guard<mutex>・unique_lock<mutex>・atomic<T>・chrono の時間。
// 大きさは libstdc++（x86-64）と同じ。値は、thread・mutex・lock は中の見えない物（interpreter.js の threadValue など）、
// atomic は T の値そのもの、時間は数（単位は型が持つ。ms はミリ秒に直したときの倍率）
T.thread = Object.freeze(new CType('thread', { size: 8, align: 8, name: 'thread' }));
T.mutex = Object.freeze(new CType('mutex', { size: 40, align: 8, name: 'mutex' }));
T.lockGuard = Object.freeze(new CType('lock', { guard: true, size: 8, align: 8, name: 'lock_guard<mutex>' }));
T.uniqueLock = Object.freeze(new CType('lock', { guard: false, size: 16, align: 8, name: 'unique_lock<mutex>' }));
export const DURATIONS = {
  nanoseconds: Object.freeze(new CType('duration', { ms: 1e-6, ratio: '1, 1000000000', size: 8, align: 8, name: 'chrono::nanoseconds' })),
  microseconds: Object.freeze(new CType('duration', { ms: 1e-3, ratio: '1, 1000000', size: 8, align: 8, name: 'chrono::microseconds' })),
  milliseconds: Object.freeze(new CType('duration', { ms: 1, ratio: '1, 1000', size: 8, align: 8, name: 'chrono::milliseconds' })),
  seconds: Object.freeze(new CType('duration', { ms: 1000, ratio: null, size: 8, align: 8, name: 'chrono::seconds' })),
};
const atomicCache = new Map();
export function atomicType(of) {
  let v = atomicCache.get(of);
  if (!v) atomicCache.set(of, (v = Object.freeze(new CType('atomic', { of, size: of.size, align: of.align }))));
  return v;
}
// 段階 2（ADR-048 の追記）：condition_variable・future<T>・promise<T>・scoped_lock<mutex, …>
T.condvar = Object.freeze(new CType('condvar', { size: 48, align: 8, name: 'condition_variable' }));
const futureCache = new Map();
/** future<T>・promise<T>（kind は 'future'・'promise'。void も使える） */
export function futureType(kind, of) {
  const key = `${kind}|${typeName(of)}`;
  let v = futureCache.get(key);
  if (!v) futureCache.set(key, (v = Object.freeze(new CType(kind, { of, size: 16, align: 8 }))));
  return v;
}
const scopedCache = new Map();
/** scoped_lock<mutex, …>（n は mutex の数。CTAD の scoped_lock lk(a, b); は n が null の仮の型から、引数の数で決める） */
export function scopedLockType(n) {
  let v = scopedCache.get(n);
  if (!v) scopedCache.set(n, (v = Object.freeze(new CType('lock', { guard: true, scoped: true, n, size: n === 1 ? 8 : 8 * (n ?? 1), align: 8,
    name: n === null ? 'scoped_lock' : `scoped_lock<${Array(n).fill('mutex').join(', ')}>` }))));
  return v;
}
/** std::launch・std::defer_lock の値の型（launch::async・launch::deferred・defer_lock） */
T.launch = Object.freeze(new CType('launch', { size: 4, align: 4, name: 'launch' }));
T.deferLock = Object.freeze(new CType('deferlock', { size: 1, align: 1, name: 'defer_lock_t' }));
// 段階 3（ADR-048 の追記）：C の <pthread.h>。大きさは glibc（x86-64）と同じ。pthread_t は数（写せる・配列に入る）なので、
// C++ の thread と違い同期の物に数えない（値は interpreter.js の pthreadValue）。mutex・条件変数は C++ と同じ種類の別の型
T.pthread = Object.freeze(new CType('pthread', { size: 8, align: 8, name: 'pthread_t' }));
T.pthreadMutex = Object.freeze(new CType('mutex', { size: 40, align: 8, name: 'pthread_mutex_t', c: true }));
T.pthreadCond = Object.freeze(new CType('condvar', { size: 48, align: 8, name: 'pthread_cond_t', c: true }));
export const isThreadType = (t) => t?.kind === 'thread';
export const isMutexType = (t) => t?.kind === 'mutex';
export const isLockType = (t) => t?.kind === 'lock';
export const isAtomic = (t) => t?.kind === 'atomic';
export const isDuration = (t) => t?.kind === 'duration';
/** 写せない・データ競合を数えない、同期の物（thread・mutex・lock・atomic。段階 2 の condition_variable・future・promise） */
export const isSyncType = (t) => ['thread', 'mutex', 'lock', 'atomic', 'condvar', 'future', 'promise'].includes(t?.kind);
export const isFutureType = (t) => t?.kind === 'future';
export const isPromiseType = (t) => t?.kind === 'promise';
export const isCondVar = (t) => t?.kind === 'condvar';
const vecCache = new Map();
/** C++ の std::vector<T>（ADR-009 の追記 5c）。値の型。大きさは libstdc++ と同じ 24 バイト（中身はヒープにあるが、入門では値として見せる） */
export function vector(of) {
  let v = vecCache.get(of);
  if (!v) vecCache.set(of, (v = Object.freeze(new CType('vector', { of, size: 24, align: 8 }))));
  return v;
}
export const isVector = (t) => t?.kind === 'vector';
const dequeCache = new Map();
/**
 * C++ の std::deque<T>（ADR-043）。vector と同じ「要素の並び」の値に deque の印を付ける（[ ]・範囲 for・ランダムアクセスの
 * イテレーターは vector の仕組みのまま）。大きさは libstdc++ と同じ 80 バイト。要素を指すポインタ・参照の位置は、先頭に足しても
 * 動かない番号（__c.lo からの番号。iterators.js の dqLo）で持つ（本物の deque は push_front で要素を動かさない）
 */
export function dequeType(of) {
  let v = dequeCache.get(of);
  if (!v) dequeCache.set(of, (v = Object.freeze(new CType('vector', { of, deque: true, size: 80, align: 8 }))));
  return v;
}
export const isDeque = (t) => t?.kind === 'vector' && !!t.deque;
const smartCache = new Map();
/**
 * C++ の std::unique_ptr<T>・std::shared_ptr<T>・std::weak_ptr<T>（ADR-046）。値はふつうのポインタの値（箱＋ずれ。空なら null）で、
 * 持ち主かどうかは型で決める（スコープの終わり・代入・reset で指す箱を解放する）。大きさは libstdc++ と同じ（unique_ptr 8、ほかは 16）
 */
export function smartType(smart, of) {
  const key = `${smart}`;
  let m = smartCache.get(of);
  if (!m) smartCache.set(of, (m = new Map()));
  let v = m.get(key);
  if (!v) m.set(key, (v = Object.freeze(new CType('smart', { smart, of, size: smart === 'unique' ? 8 : 16, align: 8 }))));
  return v;
}
export const isSmart = (t) => t?.kind === 'smart';
/** 指す先を持つスマートポインタ（unique_ptr・shared_ptr。weak_ptr は持たない） */
export const isOwningSmart = (t) => t?.kind === 'smart' && t.smart !== 'weak';
/**
 * C++ の queue・stack・priority_queue・set（ADR-034）。値の持ち方は vector と同じ（要素の並び。写す・代入する・画面に見せるのは
 * vector の仕組みのまま）で、型に種類（adapter）の印を付ける。使えるメソッド・[ ]・範囲 for は静的な検査が種類で分ける。
 * 並び：queue は先頭から、stack は下から上（右端が上）、priority_queue はヒープの配列の順（libstdc++ の push_heap・pop_heap）、
 * set は比べ方の順。cmp は比べ方（priority_queue・set の less・greater）。大きさは libstdc++ と同じ
 */
export const ADAPTERS = { queue: 80, stack: 80, priority_queue: 32, set: 48 };
const adapterCache = new Map();
const unorderedSetCache = new Map();
const multisetCache = new Map();
export function adapterType(adapter, of, cmp = 'less', multi = false) {
  // cmp は 'less'・'greater' か、自分で書いた比べ方の型（operator() を持つ構造体。ADR-036）。鍵は値そのもの
  if (cmp === 'hash') {   // unordered_set<T>（ADR-040）：set と同じ種類（adapter は 'set'）に unordered の印。比べ方はない。大きさは libstdc++ と同じ 56
    let u = unorderedSetCache.get(of);
    if (!u) unorderedSetCache.set(of, (u = Object.freeze(new CType('vector', { of, adapter: 'set', cmp: null, unordered: true, size: 56, align: 8 }))));
    return u;
  }
  // multiset<T>（ADR-042）：set と同じ種類（adapter は 'set'）に multi の印。同じ値を何度でも入れられる。大きさは set と同じ 48
  const cache = multi ? multisetCache : adapterCache;
  let byCmp = cache.get(adapter);
  if (!byCmp) cache.set(adapter, (byCmp = new Map()));
  let m = byCmp.get(cmp);
  if (!m) byCmp.set(cmp, (m = new Map()));
  let t = m.get(of);
  if (!t) m.set(of, (t = Object.freeze(new CType('vector', { of, adapter, cmp: adapter === 'priority_queue' || adapter === 'set' ? cmp : null, ...(multi ? { multi: true } : {}), size: ADAPTERS[adapter], align: 8 }))));
  return t;
}
/** 比べ方が自分で書いたもの（要素の型の operator<・operator> か、比べ方の型の operator()）か。set は赤黒木の形を本物と同じに持つ（ADR-036） */
export const userOrdered = (t) => (t?.adapter === 'priority_queue' || t?.adapter === 'set') && !t.unordered && (typeof t.cmp !== 'string' || (t.of?.kind === 'struct' && !t.of.stdPair && !t.of.mapPair));
/** queue・stack・priority_queue・set か（ADR-034） */
export const isAdapter = (t) => t?.kind === 'vector' && !!t.adapter;
/** vector そのもの（queue などでない） */
export const isPlainVector = (t) => t?.kind === 'vector' && !t.adapter;
/** 比べ方の関数オブジェクトの型 less<T>・greater<T>（<functional>。priority_queue・set の型引数。ADR-034） */
const cmpCache = new Map();
export function comparatorType(name, of) {
  // 鍵は要素の型そのもの（名前の文字列にすると、2 回目の実行で前の実行の構造体の型を返してしまう。ADR-036 で見つけた）
  let m = cmpCache.get(name);
  if (!m) cmpCache.set(name, (m = new Map()));
  let t = m.get(of);
  if (!t) m.set(of, (t = Object.freeze(new CType('cmp', { cmpName: name, of, name: `${name}<${typeName(of)}>`, size: 1, align: 1 }))));
  return t;
}
/** 型の書き方：priority_queue<int, vector<int>, greater<int>>・set<int, greater<int>>（比べ方が less なら書かない） */
function adapterName(t) {
  const of = typeName(t.of);
  if (t.unordered) return `unordered_set<${of}>`;   // ADR-040
  const cmp = !t.cmp ? null : typeof t.cmp === 'string' ? `${t.cmp}<${of}>` : typeName(t.cmp);   // 自分で書いた比べ方の型はその名前（ADR-036）
  if (t.adapter === 'priority_queue') return t.cmp === 'less' ? `priority_queue<${of}>` : `priority_queue<${of}, vector<${of}>, ${cmp}>`;
  const sn = t.multi ? 'multiset' : 'set';   // multiset（ADR-042）
  if (t.adapter === 'set') return t.cmp === 'less' ? `${sn}<${of}>` : `${sn}<${of}, ${cmp}>`;
  return `${t.adapter}<${of}>`;
}
const mapCache = new Map();
const unorderedMapCache = new Map();
/**
 * C++ の std::map<K, V>（ADR-009 の追記 5c）。値の型。要素は pair<K, V>（first・second の構造体）を、キーの順に並べたもの。
 * 大きさは libstdc++ と同じ 48 バイト
 */
export function mapType(key, val, unordered = false) {
  // unordered_map<K, V>（ADR-040）：map と同じ種類に unordered の印。要素の並びはハッシュ表のつながりの順。大きさは libstdc++ と同じ 56
  const cache = unordered ? unorderedMapCache : mapCache;
  let m = cache.get(key);
  if (!m) cache.set(key, (m = new Map()));
  let t = m.get(val);
  if (!t) {
    // map の要素の pair（first はキーなので const。ADR-030）。自分で書く pair<K, V>（pairType）とは別の型で、値は写して入れ替えられる（ADR-033）
    const pair = struct(null);
    pair.alias = `pair<${typeName(key)}, ${typeName(val)}>`;
    pair.mapPair = true;
    defineStruct(pair, [{ name: 'first', type: key }, { name: 'second', type: val }]);
    t = Object.freeze(new CType('map', { key, val, pair, unordered, size: unordered ? 56 : 48, align: 8 }));
    m.set(val, t);
  }
  return t;
}
export const isMap = (t) => t?.kind === 'map';
const pairCache = new Map();
/**
 * C++ の std::pair<A, B>（<utility>。ADR-033）。値の型。first・second の 2 つのフィールドの構造体（map の要素と同じ形）で、
 * 型の名前は pair<A, B>。宣言しただけでも first・second は 0（値の初期化。makeStorage）
 */
export function pairType(a, b) {
  let m = pairCache.get(a);
  if (!m) pairCache.set(a, (m = new Map()));
  let t = m.get(b);
  if (!t) {
    t = struct(null);
    t.alias = `pair<${typeName(a)}, ${typeName(b)}>`;
    t.stdPair = true;
    defineStruct(t, [{ name: 'first', type: a }, { name: 'second', type: b }]);
    m.set(b, t);
  }
  return t;
}
/** pair<A, B> の値（自分で書く pair か map の要素の pair）か */
export const isPair = (t) => t?.kind === 'struct' && !!(t.stdPair || t.mapPair);

/**
 * C++ の標準の例外（ADR-009 の追記 5c）。base は継承の親（catch (const exception &e) で out_of_range も捕まえる）。
 * 大きさは libstdc++ と同じ（exception は 8、ほかは 16）
 */
export const EXCEPTIONS = {};
for (const [name, base] of [['exception', null], ['logic_error', 'exception'], ['runtime_error', 'exception'],
  ['out_of_range', 'logic_error'], ['invalid_argument', 'logic_error'], ['length_error', 'logic_error'], ['domain_error', 'logic_error'],
  ['overflow_error', 'runtime_error'], ['underflow_error', 'runtime_error'], ['range_error', 'runtime_error'],
  // スレッドの段階 2（ADR-048 ★10 案 a）：ライブラリが投げる例外。自分で作ることはまだ（作り方が違う：future_errc・error_code）
  ['system_error', 'runtime_error'], ['future_error', 'logic_error']]) {
  EXCEPTIONS[name] = Object.freeze(new CType('exc', { name, base: base ? EXCEPTIONS[base] : null, size: base ? 16 : 8, align: 8 }));
}
export const isExc = (t) => t?.kind === 'exc';
/** 例外の型 t は、型 want で捕まえられるか（同じか、want を親に持つ） */
export function excDerives(t, want) {
  for (let c = t; c; c = c.base) if (c === want) return true;
  return false;
}

/**
 * C++ のイテレーター（ADR-038）：cont はコンテナの型（vector・string・map・set）、to は指す要素の型
 * （map は pair<const K, V>、string は char）。isConst は const_iterator（cbegin・const のコンテナの begin）。
 * set の要素はいつも const（libstdc++ の set の iterator は const_iterator）。random は足し算・引き算・< で比べられるもの
 * （vector・string）。値は、vector・string はポインタと同じ（指す箱と位置。画面の矢印になる）、map・set は指す要素（interpreter.js）
 */
const iterCache = new Map();
/**
 * named：vector<int>::iterator と名前で書いた型・begin() などの戻り値（g++ の文面では 'std::vector<int>::iterator' と書く）。
 * auto で受けた変数・it + 1 の結果は名前のない型（__gnu_cxx::__normal_iterator<int*, std::vector<int> >）。値と使い方は同じ
 */
export function iterType(cont, isConst = false, named = false) {
  let m = iterCache.get(cont);
  if (!m) iterCache.set(cont, (m = new Map()));
  const key = `${isConst}|${named}`;
  let t = m.get(key);
  if (!t) {
    const to = cont === T.string ? T.char : cont.kind === 'map' ? cont.pair : cont.of;
    const random = cont === T.string || (cont.kind === 'vector' && !cont.adapter);
    // forward：unordered_map・unordered_set のイテレーター（前にしか進めない。--it・prev は使えない。ADR-040）
    m.set(key, (t = Object.freeze(new CType('iter', { cont, to, isConst, named, random, forward: !!cont.unordered, elemConst: isConst || cont.adapter === 'set', size: 8, align: 8 }))));
  }
  return t;
}
export const isIter = (t) => t?.kind === 'iter';
/** vector・string のイテレーター（値がポインタと同じもの。足し算・引き算・< が使える） */
export const isRandomIter = (t) => t?.kind === 'iter' && t.random;

/** ラムダ式の値（クロージャ。Phase 6b）：fn は呼び出しの型、lambda は式の節。ラムダ式ごとに別の型 */
export function closure(fn, lambda) {
  return Object.freeze(new CType('closure', { fn, lambda, size: 1, align: 1 }));
}
export const isClosure = (t) => t?.kind === 'closure';
/**
 * decltype(cmp) の型（cmp は auto で宣言したラムダ式の変数。ADR-037）：priority_queue・set の比べ方の型引数にだけ使う。
 * lambda はラムダ式の節（呼び出しの型は静的な検査が付ける lambda.ctype）。ラムダ式ごとに 1 つ
 */
const lambdaTypes = new WeakMap();
export function lambdaType(lambda, varName) {
  let t = lambdaTypes.get(lambda);
  if (!t) lambdaTypes.set(lambda, (t = Object.freeze(new CType('lambda', { lambda, varName, name: `decltype(${varName})`, size: 1, align: 1 }))));
  return t;
}

export const isAuto = (t) => t === T.auto || (t?.kind === 'ref' && t.to === T.auto);

const refCache = new Map();
/** C++ の参照の型（int &・const int &。ADR-009 の追記 5a）。大きさは参照する型と同じ（sizeof(r) は sizeof(int)） */
export function ref(to, isConst = false) {
  const key = to;
  let m = refCache.get(key);
  if (!m) refCache.set(key, (m = {}));
  const k = isConst ? 'c' : 'm';
  if (!m[k]) m[k] = Object.freeze(new CType('ref', { to, isConst, size: to.size, align: to.align }));
  return m[k];
}
export const isRef = (t) => t?.kind === 'ref';

const ptrCache = new WeakMap();
/** to を指すポインタの型 */
export function ptr(to) {
  let p = ptrCache.get(to);
  if (!p) {
    p = Object.freeze(new CType('ptr', { to, size: 8, align: 8 }));
    ptrCache.set(to, p);
  }
  return p;
}

/** 要素 of・長さ length（不明は null。int a[] の引数・初期化子で決まる前）の配列の型 */
export function array(of, length) {
  return Object.freeze(new CType('array', { of, length, size: length == null ? 0 : of.size * length, align: of.align }));
}

/** 関数の型 */
export function func(ret, params, variadic = false) {
  return Object.freeze(new CType('func', { ret, params, variadic, size: 1, align: 1 }));
}

/**
 * テンプレートの型パラメータ（template <typename T> の T。ADR-018）。関数テンプレートの引数の形（型引数を決めるための型）にだけ使い、
 * 実行する関数・変数の型には現れない（実体を作るときに、決まった型に置き換える）
 */
export function tparam(name) {
  return Object.freeze(new CType('tparam', { name, size: 0, align: 1 }));
}

/** 引数の形の中の、型パラメータを含むクラステンプレート（Stack<T>）。決まった型引数で実体を作る前の形（ADR-018） */
export function tinst(template, args) {
  return Object.freeze(new CType('tinst', { template, args, name: `${template}<${args.map(a => typeName(a)).join(', ')}>`, size: 0, align: 1 }));
}

/** 型パラメータを含む形か */
export function hasTparam(t) {
  if (!t) return false;
  switch (t.kind) {
    case 'tparam': case 'tinst': return true;
    case 'ptr': case 'ref': return hasTparam(t.to);
    case 'array': case 'vector': return hasTparam(t.of);
    case 'map': return hasTparam(t.key) || hasTparam(t.val);
    case 'func': return hasTparam(t.ret) || t.params.some(hasTparam);
    default: return false;
  }
}

/**
 * 構造体の型。定義（フィールド）は defineStruct で足す（struct Node の中で struct Node * を使えるように、先に作る）。
 * @param {string|null} tag struct のタグ（struct Node の Node）。無名なら null
 */
export function struct(tag) {
  return new CType('struct', { tag, alias: null, fields: null, size: 0, align: 1 });
}

/** 構造体のフィールドを決め、各フィールドの位置（パディングを含む）と大きさを計算する */
export function defineStruct(st, fields, start = 0) {
  let off = start;   // start：仮想関数の表へのポインタ（8 バイト）の後ろから（Phase 7）
  let align = start ? 8 : 1;
  st.fields = fields.map(({ name, type, defaultInit, loc, isConst }) => {
    off = alignUp(off, type.align);
    const f = { name, type, offset: off };
    if (isConst) f.isConst = true;   // const char *name（指す先が const。ADR-026）
    if (defaultInit) f.defaultInit = defaultInit;   // メンバーの初期値（C++。Phase 7 のあと）
    if (loc) f.loc = loc;   // 宣言の位置（フィールドについてのエラー。ADR-021）
    off += type.size;
    align = Math.max(align, type.align);
    return f;
  });
  st.align = align;
  st.size = alignUp(off, align) || 0;
  return st;
}

const alignUp = (n, a) => Math.ceil(n / a) * a;

/**
 * 派生クラス（継承。Phase 7）：基底クラスのフィールドを先頭に同じ位置のまま並べ、自分のフィールドをその後ろに置く（g++ と同じ）。
 * 基底クラスが C の構造体と同じ単純なもの（podBase）なら sizeof の後ろから、そうでなければ詰め物の前（データの終わり）から置く。
 * フィールドのない基底クラスは場所を取らない。owner：フィールドを宣言したクラス（private・protected の確かめに使う）
 */
export function defineDerived(st, base, fields, podBase) {
  const inherited = base.fields.map(f => ({ ...f }));
  const dataEnd = Math.max(base.polymorphic ? 8 : 0, ...base.fields.map(f => f.offset + f.type.size));
  let off = base.fields.length === 0 && !base.polymorphic ? 0 : podBase ? base.size : dataEnd;
  let align = base.align;
  const own = fields.map(({ name, type, defaultInit, isConst }) => {
    off = alignUp(off, type.align);
    const f = { name, type, offset: off, owner: st };
    if (isConst) f.isConst = true;
    if (defaultInit) f.defaultInit = defaultInit;
    off += type.size;
    align = Math.max(align, type.align);
    return f;
  });
  st.fields = [...inherited, ...own];
  st.align = align;
  st.size = Math.max(alignUp(off, align), base.size, 1);
  st.base = base;
  return st;
}

/** b が a の基底クラス（a 自身を含まない） */
export function isBaseOf(b, a) {
  for (let t = a?.base; t; t = t.base) if (t === b) return true;
  return false;
}

export const isInteger = (t) => !!t?.integer;
export const isFloating = (t) => !!t?.floating;
export const isArith = (t) => isInteger(t) || isFloating(t);
export const isPointer = (t) => t?.kind === 'ptr';
export const isArray = (t) => t?.kind === 'array';
export const isStruct = (t) => t?.kind === 'struct';
export const isFunc = (t) => t?.kind === 'func';
export const isVoid = (t) => t?.kind === 'void';
export const isScalar = (t) => isArith(t) || isPointer(t);
export const isCharType = (t) => t === T.char || t === T.schar || t === T.uchar;
/** 64 ビットの整数（値を BigInt で持つ） */
export const isWide = (t) => isInteger(t) && t.size === 8;

/** 整数の昇格（int より小さい整数は int に） */
export function promote(t) {
  if (isInteger(t) && t.rank < T.int.rank) return T.int;
  return t;
}

/** 算術の通常の変換（2 項の演算の型） */
export function usualArith(a, b) {
  if (a === T.double || b === T.double) return T.double;
  if (a === T.float || b === T.float) return T.float;
  a = promote(a); b = promote(b);
  if (a === b) return a;
  if (a.signed === b.signed) return a.rank >= b.rank ? a : b;
  const [u, s] = a.signed ? [b, a] : [a, b];
  if (u.rank >= s.rank) return u;
  if (s.size > u.size) return s;
  return unsignedOf(s);
}

export function unsignedOf(t) {
  return { char: T.uchar, schar: T.uchar, short: T.ushort, int: T.uint, long: T.ulong, llong: T.ullong }[t.kind] ?? t;
}

/** 同じ型か（ポインタ・配列は中身まで比べる） */
export function sameType(a, b) {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'ptr') return sameType(a.to, b.to);
  if (a.kind === 'array') return sameType(a.of, b.of) && (a.length == null || b.length == null || a.length === b.length);
  if (a.kind === 'vector') return sameType(a.of, b.of) && (a.adapter ?? null) === (b.adapter ?? null) && (a.cmp ?? null) === (b.cmp ?? null) && !!a.multi === !!b.multi && !!a.deque === !!b.deque;
  if (a.kind === 'smart') return a.smart === b.smart && sameType(a.of, b.of);   // ADR-046
  if (a.kind === 'atomic' || a.kind === 'future' || a.kind === 'promise') return sameType(a.of, b.of);   // ADR-048
  if (a.kind === 'lock' && (a.scoped || b.scoped)) return a.scoped === b.scoped && a.n === b.n;
  if (a.kind === 'map') return sameType(a.key, b.key) && sameType(a.val, b.val) && !!a.unordered === !!b.unordered;
  if (a.kind === 'iter') return sameType(a.cont, b.cont) && a.isConst === b.isConst;   // 名前で書いたかは問わない（ADR-038）
  // 関数の型（関数へのポインタの代入・引数。Phase 6a）：戻り値と引数の型が同じ
  if (a.kind === 'func') return sameType(a.ret, b.ret) && a.variadic === b.variadic && a.params.length === b.params.length && a.params.every((p, i) => sameType(p, b.params[i]));
  return false;
}

/**
 * 型の書き方（gdb・gcc の書き方）。name を渡すと宣言の形（int *p・int a[5]・char *argv[]）にする。
 * 構造体は、typedef の名前があればそれ（Point）、なければ struct Node。
 */
export function typeName(t, name = '') {
  const inner = (s) => (s ? ` ${s}` : '');
  switch (t.kind) {
    case 'ptr': {
      const n = t.to.kind === 'array' || t.to.kind === 'func' ? `(*${name})` : `*${name}`;
      return typeName(t.to, n).replace(/ \*/, ' *');
    }
    case 'array': return typeName(t.of, `${name}[${t.length ?? ''}]`);
    case 'func': return typeName(t.ret, `${name}(${t.params.map(p => typeName(p)).join(', ')}${t.variadic ? ', ...' : ''})`);
    case 'struct': return `${t.alias ?? (t.tag ? `struct ${t.tag}` : 'struct {...}')}${inner(name)}`;
    case 'ref': return `${t.isConst ? 'const ' : ''}${typeName(t.to)} &${name}`;
    case 'vector': return `${t.adapter ? adapterName(t) : `${t.deque ? 'deque' : 'vector'}<${typeName(t.of)}>`}${inner(name)}`;
    case 'closure': return `lambda${inner(name)}`;
    case 'smart': return `${t.smart}_ptr<${typeName(t.of)}>${inner(name)}`;   // ADR-046
    case 'atomic': return `atomic<${typeName(t.of)}>${inner(name)}`;   // ADR-048
    case 'future': case 'promise': return `${t.kind}<${typeName(t.of)}>${inner(name)}`;   // ADR-048 段階 2
    case 'map': return `${t.unordered ? 'unordered_map' : 'map'}<${typeName(t.key)}, ${typeName(t.val)}>${inner(name)}`;
    case 'iter': return `${typeName(t.cont)}::${t.isConst ? 'const_iterator' : 'iterator'}${inner(name)}`;
    default: return `${t.name}${inner(name)}`;
  }
}

const GCC_INT_NAMES = {
  short: 'short int', ushort: 'short unsigned int', long: 'long int', ulong: 'long unsigned int',
  llong: 'long long int', ullong: 'long long unsigned int',
};

/** gcc の診断の型の書き方（long は 'long int'、unsigned long は 'long unsigned int'。ほかは typeName と同じ） */
export function gccTypeName(t, name = '') {
  if (t.kind === 'ptr') {
    const n = t.to.kind === 'array' || t.to.kind === 'func' ? `(*${name})` : `*${name}`;
    return gccTypeName(t.to, n).replace(/ \*/, ' *');
  }
  if (t.kind === 'array') return gccTypeName(t.of, `${name}[${t.length ?? ''}]`);
  // 関数の型：gcc（C）は引数を「,  」（空白 2 つ）でつなぎ、引数のない関数を (void) と書く（Phase 6a）
  if (t.kind === 'func') return gccTypeName(t.ret, `${name}(${t.params.length ? t.params.map(p => gccTypeName(p)).join(',  ') : 'void'}${t.variadic ? ',  ...' : ''})`);
  if (GCC_INT_NAMES[t.kind]) return `${GCC_INT_NAMES[t.kind]}${name ? ` ${name}` : ''}`;
  return typeName(t, name);
}

/** 書いた写すコンストラクタ（C(const C &o)・C(C &o)）。なければ null（ADR-020） */
export function userCopyCtor(st) {
  return (st?.cls?.ovs?.get(st.tag) ?? []).find(o => o.type.params.length >= 1 && isRef(o.type.params[0]) && o.type.params[0].to === st
    && (o.params ?? []).slice(1).every(p => p.defaultArg)) ?? null;
}

/** 写すときに、書いた写すコンストラクタを呼ぶ所がある（クラス・基底クラス・フィールド・フィールドの配列の要素。ADR-020） */
export function needsCopyCall(t) {
  if (isArray(t)) return needsCopyCall(t.of);
  if (!isStruct(t)) return false;
  return !!userCopyCtor(t) || needsCopyCall(t.base) || t.fields.some(f => (f.owner ?? t) === t && needsCopyCall(f.type));
}
