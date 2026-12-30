/**
 * parse.js — C のソース → ESTree 名の AST
 *
 * - 文・宣言・関数の形は `@lezer/cpp`（C++ の文法。C も読める）の木から作る
 * - **式は、木を使わずに字句から読み直す**（下の ExprParser）。`@lezer/cpp` の式の木は C の優先順位と合わない所がある：
 *   `*p = 1` を `*(p = 1)`、`(double)a / b` を `(double)(a / b)`、`x = a ? 1 : 2` を `(x = a) ? 1 : 2`、
 *   `sizeof a / sizeof a[0]` を `sizeof(a / …)`、`-x++` を `(-x)++` と読み、`~x` は読めない（docs/phase0-report.md 4 節）。
 *   木からは式の範囲（どこからどこまでが式か）だけを使う
 * - C で C++ だけのキーワード（`new`・`class`）を変数名にしたプログラムは、読む前に同じ長さの名前に置き換える（lexer.js）
 * - 前処理：`#include <…>` は覚えるだけ、`#define` は字句の置き換え（引数のあるマクロも）。ほかの指令は対応しない
 *
 * 位置は JSInterpreter に合わせる：loc = {line（1 始まり）, column（1 始まり）}、
 * end = {line, column（1 始まりの最後の文字）}。end は式にだけ付け、文には付けない（JavaVisualizer の ADR-003）。
 */
import { parser as cppParser } from '@lezer/cpp';
import { tokenize, maskCppKeywords, unescape, LexError } from './lexer.js';
import { CSyntaxError, CUnsupportedError, existsMessage } from './errors.js';
import { structureError } from './structure.js';
import { CChar } from './memory.js';
import { cppNameHeaders, cTypeHeaders, isStdHeader } from './known-names.js';
import { laterSyntaxError } from './later-syntax.js';
import { STD_TYPEDEF_TYPES, STD_TYPEDEF_NAMES, headerTypedefs, STDINT_MACROS } from './std-typedefs.js';
import { T, CType, DURATIONS, atomicType, futureType, scopedLockType, smartType, ptr, ref, isRef, array, func, vector, dequeType, mapType, pairType, adapterType, comparatorType, sameType, EXCEPTIONS, struct, defineStruct, defineDerived, isArray, isFunc, isInteger, isWide, isArith, typeName, tparam, tinst, hasTparam, lambdaType, iterType } from './types.js';

/** ソースの位置 → 行・桁 */
export function positionMapper(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  const lineOf = (off) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo;
  };
  return {
    loc(off) { const l = lineOf(off); return { line: l + 1, column: off - starts[l] + 1 }; },
    end(off) { const l = lineOf(Math.max(0, off - 1)); return { line: l + 1, column: off - starts[l] }; },
  };
}

/** 標準のヘッダーが定めるマクロ（値の字句） */
const HEADER_MACROS = {
  // stdin：ファイルは扱わないので、fgets に渡す印（読むのはいつも入力欄）
  'stdio.h': { NULL: '((void *)0)', EOF: '(-1)', stdin: '((void *)0)' },
  'stdlib.h': { NULL: '((void *)0)', RAND_MAX: '2147483647', EXIT_SUCCESS: '0', EXIT_FAILURE: '1' },
  'string.h': { NULL: '((void *)0)' },
  'stddef.h': { NULL: '((void *)0)' },
  'stdbool.h': { bool: '_Bool', true: '1', false: '0' },
  'limits.h': {
    INT_MAX: '2147483647', INT_MIN: '(-2147483647 - 1)', UINT_MAX: '4294967295U', LONG_MAX: '9223372036854775807L',
    LONG_MIN: '(-9223372036854775807L - 1L)', CHAR_MAX: '127', CHAR_MIN: '(-128)', SHRT_MAX: '32767', SHRT_MIN: '(-32768)',
    UCHAR_MAX: '255', CHAR_BIT: '8', LLONG_MAX: '9223372036854775807LL', LLONG_MIN: '(-9223372036854775807LL - 1LL)',
    ULONG_MAX: '18446744073709551615UL',
  },
  'stdint.h': STDINT_MACROS,   // ADR-041
  'pthread.h': { NULL: '((void *)0)' },   // スレッドの段階 3（ADR-048 の追記）：glibc の <pthread.h>・<unistd.h> は NULL も定める
  'unistd.h': { NULL: '((void *)0)' },
  'math.h': { M_PI: '3.14159265358979323846', M_E: '2.7182818284590452354', INFINITY: '(1.0 / 0.0)', NAN: '(0.0 / 0.0)' },
};
/** 対応している標準のヘッダー */
/** #include <stdarg.h>（C++ は <cstdarg> も）の行（ADR-031・ADR-032。structure.js も使う） */
export const STDARG_INCLUDE = /^[ \t]*#[ \t]*include[ \t]*<(?:stdarg\.h|cstdarg)>/m;
export const KNOWN_HEADERS = new Set(['stdio.h', 'stdlib.h', 'string.h', 'stdbool.h', 'math.h', 'limits.h', 'stddef.h', 'ctype.h', 'time.h', 'stdarg.h', 'stdint.h',   // stdint.h（ADR-041）
  'pthread.h', 'unistd.h', 'stdatomic.h',
  'assert.h']);   // assert（ADR-051）   // スレッドの段階 3（ADR-048 の追記。C だけ）
/** C の <pthread.h> の型（ADR-048 段階 3） */
const PTHREAD_TYPES = { pthread_t: T.pthread, pthread_mutex_t: T.pthreadMutex, pthread_cond_t: T.pthreadCond };
/** C の <stdatomic.h> の型の別名（ADR-048 段階 3 ★13。C++ の atomic<T> と同じ整数と bool） */
const STDATOMIC_TYPES = { atomic_bool: T.bool, atomic_char: T.char, atomic_schar: T.schar, atomic_uchar: T.uchar, atomic_short: T.short, atomic_ushort: T.ushort,
  atomic_int: T.int, atomic_uint: T.uint, atomic_long: T.long, atomic_ulong: T.ulong, atomic_llong: T.llong, atomic_ullong: T.ullong };
/**
 * glibc の機能の印（features.h は最初の #include で 1 回だけ読む）：これらのどれかを最初の #include より前に #define したときだけ、
 * -std=c17 でも usleep などの POSIX・BSD の関数が宣言される（gcc 13 で確かめた。ADR-048 段階 3 ★12）
 */
const FEATURE_MACROS = ['_DEFAULT_SOURCE', '_GNU_SOURCE', '_BSD_SOURCE', '_XOPEN_SOURCE'];
/**
 * C++ で対応しているヘッダー（ADR-009）。C のヘッダーの C++ の名前（<cstdio>）は、C のヘッダーと同じ関数・マクロにする。
 * C++ では NULL は 0（void * から別のポインタへは、暗黙に変換できないので）
 */
export const CPP_HEADERS = {
  iostream: null, string: null, vector: null, map: null, algorithm: null, utility: null, stdexcept: null, exception: null,
  queue: null, stack: null, set: null, functional: null,   // ADR-034
  iterator: null,   // distance・next・prev・advance（ADR-038）
  unordered_map: null, unordered_set: null,   // ADR-040
  deque: null,   // ADR-043
  numeric: null,   // accumulate・iota・gcd・lcm（ADR-045）
  memory: null,   // unique_ptr・shared_ptr・weak_ptr（ADR-046）
  iomanip: null, sstream: null,   // 出力の書式と文字列のストリーム（ADR-052）
  thread: null, mutex: null, atomic: null, chrono: null,   // スレッド（ADR-048 段階 1）
  condition_variable: null, future: null, system_error: null,   // スレッドの段階 2（ADR-048 の追記）
  cstdio: 'stdio.h', cstdlib: 'stdlib.h', cstring: 'string.h', cmath: 'math.h', climits: 'limits.h', cstddef: 'stddef.h',
  cctype: 'ctype.h', ctime: 'time.h', cstdarg: 'stdarg.h', cstdint: 'stdint.h', cassert: 'assert.h', 'assert.h': 'assert.h',   // assert（ADR-051）
  'stdio.h': 'stdio.h', 'stdlib.h': 'stdlib.h', 'string.h': 'string.h', 'math.h': 'math.h', 'limits.h': 'limits.h',
  'stddef.h': 'stddef.h', 'ctype.h': 'ctype.h', 'time.h': 'time.h', 'stdarg.h': 'stdarg.h', 'stdint.h': 'stdint.h',
};
/** C++ の標準ライブラリの名前（std::）。using namespace std; があるか、std:: を付けたときに使える */
export const STD_NAMES = new Set(['cout', 'cin', 'cerr', 'endl', 'string']);
/** C++ の標準ライブラリのテンプレート（vector<int>。ADR-009 の追記 5c） */
const TEMPLATES = new Set(['vector', 'map', 'pair', 'queue', 'stack', 'priority_queue', 'set', 'unordered_map', 'unordered_set', 'multiset', 'deque', 'unique_ptr', 'shared_ptr', 'weak_ptr',
  'lock_guard', 'unique_lock', 'atomic', 'future', 'promise', 'scoped_lock']);   // ADR-048   // pair<A, B>（ADR-033）・queue など（ADR-034）・unordered（ADR-040）・multiset（ADR-042）・deque（ADR-043）
/** 型引数の中だけで使える比べ方の型（priority_queue<int, vector<int>, greater<int>>・set<int, greater<int>>。ADR-034） */
const CMP_TEMPLATES = new Set(['less', 'greater']);

/**
 * スレッドの型（ADR-048）：名前 → [型, 使えるようにするヘッダー]。lock_guard・unique_lock は < > を書かない形も使える
 * （C++17 のクラステンプレートの引数の推論。引数は mutex だけなので型は決まる）。chrono の時間は、<chrono> のほか <thread>・<mutex> も含む（libstdc++）
 */
// 段階 2：libstdc++ の <future> は thread・mutex・condition_variable・atomic も含み、<condition_variable> は mutex・lock_guard・unique_lock を含む（g++ 13 で確かめた）
const MUTEX_HEADERS = ['mutex', 'condition_variable', 'future'];
const THREAD_TYPES = { thread: [T.thread, ['thread', 'future']], mutex: [T.mutex, MUTEX_HEADERS], lock_guard: [T.lockGuard, MUTEX_HEADERS], unique_lock: [T.uniqueLock, MUTEX_HEADERS],
  condition_variable: [T.condvar, ['condition_variable', 'future']], scoped_lock: [scopedLockType(null), ['mutex', 'future']],
  // 文字列のストリーム（<sstream>。ADR-052）：スレッドの型と同じく、ヘッダーを含めていれば型の名前として引ける
  stringstream: [T.stringstream, ['sstream']], ostringstream: [T.ostringstream, ['sstream']], istringstream: [T.istringstream, ['sstream']] };   // 段階 2：scoped_lock lk(a, b);（mutex の数は静的な検査が引数から決める）
const TEMPLATE_HEADERS = { lock_guard: MUTEX_HEADERS, unique_lock: MUTEX_HEADERS, atomic: ['atomic', 'future'], future: ['future'], promise: ['future'], scoped_lock: ['mutex', 'future'] };
const CHRONO_HEADERS = ['chrono', 'thread', 'mutex', 'condition_variable', 'future'];
/** <thread>・<mutex> にあるが、段階 1 ではまだ扱わない型（ADR-048）。「型が見つかりません」でなく、まだ対応していないと言う */
const THREAD_LATER = Object.fromEntries([
  ...['recursive_mutex', 'timed_mutex', 'recursive_timed_mutex', 'once_flag'].map(n => [n, ['mutex']]),
  ...['shared_future', 'packaged_task'].map(n => [n, ['future']]), ['condition_variable_any', ['condition_variable']],
  ['jthread', ['thread']],
]);
/** 100ms などの時間のリテラル（ADR-048）の単位 */
const CHRONO_SUFFIX = { ms: 'milliseconds', us: 'microseconds', ns: 'nanoseconds', s: 'seconds' };

/** スレッドの型の名前（std:: を付けない形。chrono::milliseconds も）から型。ヘッダーがなければ誤り。当てはまらなければ null */
function threadStdType(ctx, name, pos) {
  let type, headers;
  if (THREAD_TYPES[name]) [type, headers] = THREAD_TYPES[name];
  else if (name.startsWith('chrono::') && DURATIONS[name.slice(8)]) { type = DURATIONS[name.slice(8)]; headers = CHRONO_HEADERS; }
  else return null;
  if (!headers.some(h => ctx.includes.has(h))) {
    throw ctx.syntaxError(`std::${name} を使うには #include <${headers[0]}> が必要です`, pos,
      `'${name.replace(/^chrono::/, '')}' is not a member of 'std${name.startsWith('chrono::') ? '::chrono' : ''}'`);
  }
  return type;
}

/** スレッドの例外（ADR-048 ★10）は、定めるヘッダーを含めたときだけ（future_error は <future>、system_error は <system_error>・<iostream>・<future>。g++ 13 で確かめた） */
const EXC_HEADERS = { future_error: ['future'], system_error: ['system_error', 'iostream', 'future'] };
function excVisible(ctx, name) {
  return !EXC_HEADERS[name] || EXC_HEADERS[name].some(h => ctx.includes.has(h));
}

/** lock_guard<…>・atomic<…> のヘッダー（ADR-048） */
function templateHeader(ctx, name, pos) {
  const hs = TEMPLATE_HEADERS[name];
  if (hs && !hs.some(h => ctx.includes.has(h))) throw ctx.syntaxError(`std::${name} を使うには #include <${hs[0]}> が必要です`, pos, `'${name}' is not a member of 'std'`);
}

/**
 * 標準ライブラリのテンプレートの型を、読んだ型引数から作る（宣言の型と式の中の型で同じ。ADR-033・ADR-034）。
 * err(日本語, 英語, 対応していないか)：誤りを作る。constFirst：pair<const K, V>（map の要素の型）
 */
function stdTemplate(name, args, err, constFirst = false) {
  // スマートポインタを入れられるのは vector だけ（ADR-046。map・set・queue・deque・pair の要素はまだ）
  const smartIn = (t) => t?.kind === 'smart' || ((t?.kind === 'vector' || t?.kind === 'array') && smartIn(t.of)) || (t?.kind === 'map' && (smartIn(t.key) || smartIn(t.val)));
  if (name !== 'vector' && !name.endsWith('_ptr') && args.some(smartIn)) throw err(`スマートポインタを ${name} に入れること（vector に入れられます）`, `a smart pointer in std::${name}`, true);
  const count = (want) => {
    if (args.length !== want) throw err(`${name} の < > の中には型を ${want} つ書きます`, `wrong number of template arguments (${args.length}, should be ${want})`);
  };
  const cmpOf = (t, i) => {   // 比べ方の型引数：less<要素の型>・greater<要素の型>・自分で書いた比べ方の型（構造体。operator() は静的な検査が調べる。ADR-036）
    if (t?.kind === 'struct' && !t.stdPair && !t.mapPair) return t;
    if (t?.kind === 'lambda') return t;   // decltype(cmp)（ADR-037）
    if (t?.kind === 'ptr') throw err(`${name} の比べ方に関数へのポインタを使うこと（比べ方の型 struct … { bool operator()(…) const; } が使えます）`, `a function pointer as the comparison type of std::${name}`, true);
    if (t?.kind !== 'cmp') throw err(`${name} の比べ方の型 ${typeName(t)}（less<…>・greater<…>・operator() を書いた構造体が使えます）`, `the comparison type '${typeName(t)}' of std::${name}`, true);
    if (!sameType(t.of, args[0])) throw err(`要素の型（${typeName(args[0])}）と違う型の比べ方 ${typeName(t)}`, `the comparison type '${typeName(t)}' of std::${name}`, true);
    return t.cmpName;
  };
  switch (name) {
    case 'map':   // map<K, V, Cmp>（比べ方の型を書く）はまだ（キーの型の operator< か pair・数・文字列の順。ADR-044）
      if (args.length > 2) throw err('map の 3 つ目の型引数（比べ方の型）', 'the comparison type of std::map', true);
      count(2);
      return mapType(args[0], args[1]);
    // unordered_map<K, V>・unordered_set<T>（ADR-040）：ハッシュの型・等しさの型を書くのはまだ
    case 'unordered_map':
      if (args.length > 2) throw err('unordered_map の 3 つ目の型引数（ハッシュの型）', 'the hash type of std::unordered_map', true);
      count(2);
      return mapType(args[0], args[1], true);
    case 'unordered_set':
      if (args.length > 1) throw err('unordered_set の 2 つ目の型引数（ハッシュの型）', 'the hash type of std::unordered_set', true);
      count(1);
      return adapterType('set', args[0], 'hash');
    case 'pair': count(2); return constFirst ? mapType(args[0], args[1]).pair : pairType(args[0], args[1]);
    case 'less': case 'greater': count(1); return comparatorType(name, args[0]);
    case 'queue': case 'stack':
      if (args.length > 1) throw err(`${name} の 2 つ目の型引数（中の入れ物の型）`, `the container type of std::${name}`, true);
      count(1);
      return adapterType(name, args[0]);
    case 'set': case 'multiset':   // multiset（ADR-042）は set と同じ形に multi の印
      if (args.length > 2) throw err(`${name} の 3 つ目の型引数`, `the allocator type of std::${name}`, true);
      if (!args.length) count(1);
      return adapterType('set', args[0], args[1] ? cmpOf(args[1], 1) : 'less', name === 'multiset');
    case 'priority_queue':
      if (args.length > 3 || !args.length) throw err('priority_queue の < > の中には型を 1 つから 3 つ書きます', `wrong number of template arguments (${args.length}, should be at least 1)`);
      if (args[1] && !(args[1].kind === 'vector' && !args[1].adapter && sameType(args[1].of, args[0]))) {
        throw err(`priority_queue の 2 つ目の型引数 ${typeName(args[1])}（vector<${typeName(args[0])}> が使えます）`, `the container type of std::priority_queue`, true);
      }
      return adapterType('priority_queue', args[0], args[2] ? cmpOf(args[2], 2) : 'less');
    case 'lock_guard': case 'unique_lock':   // ADR-048：std::mutex だけ（recursive_mutex・timed_mutex はまだ）
      count(1);
      if (args[0]?.kind !== 'mutex') throw err(`${name}<${typeName(args[0])}>（${name}<mutex> が使えます）`, `std::${name}<${typeName(args[0])}>`, true);
      return name === 'lock_guard' ? T.lockGuard : T.uniqueLock;
    case 'future': case 'promise':   // ADR-048 段階 2：future<int>・future<void>・promise<string> など（参照の型はまだ）
      count(1);
      if (args[0]?.kind === 'ref' || args[0]?.kind === 'array' || args[0]?.kind === 'thread' || args[0]?.kind === 'mutex') throw err(`${name}<${typeName(args[0])}>`, `std::${name}<${typeName(args[0])}>`, true);
      return futureType(name, args[0]);
    case 'scoped_lock':   // ADR-048 段階 2：std::mutex だけ
      if (!args.length || args.some(a => a?.kind !== 'mutex')) throw err(`scoped_lock<${args.map(a => typeName(a)).join(', ')}>（scoped_lock<mutex>・scoped_lock<mutex, mutex> が使えます）`, `std::scoped_lock<${args.map(a => typeName(a)).join(', ')}>`, true);
      return scopedLockType(args.length);
    case 'atomic':   // ADR-048：整数と bool（atomic<double>・ポインタ・構造体はまだ）
      count(1);
      if (!isInteger(args[0])) throw err(`atomic<${typeName(args[0])}>（atomic<int>・atomic<long>・atomic<bool> などが使えます）`, `std::atomic<${typeName(args[0])}>`, true);
      return atomicType(args[0]);
    case 'unique_ptr': case 'shared_ptr': case 'weak_ptr':   // ADR-046：デリーター（2 つ目の型引数）はまだ
      if (name === 'unique_ptr' && args.length > 1) throw err('unique_ptr の 2 つ目の型引数（解放の仕方の型。デリーター）', 'a custom deleter of std::unique_ptr', true);
      count(1);
      return smartType(name.slice(0, -4), args[0]);
    case 'deque':   // ADR-043
      if (args.length > 1) throw err('deque の 2 つ目の型引数', 'the allocator type of std::deque', true);
      count(1);
      return dequeType(args[0]);
    default: count(1); return vector(args[0]);
  }
}

/** @lezer/cpp が PrimitiveType と読む語のうち、言語の型の語（ほかの size_t などは typedef の名前。ADR-041） */
const PRIMITIVE_WORDS = new Set(['bool', 'char', 'int', 'float', 'double', 'void']);
const TYPE_WORDS = new Set(['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', '_Bool', 'const', 'volatile', 'struct', 'union', 'enum']);
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>=', '&=', '^=', '|=']);
const BIN_PREC = {
  '||': 4, '&&': 5, '|': 6, '^': 7, '&': 8, '==': 9, '!=': 9, '<': 10, '>': 10, '<=': 10, '>=': 10,
  '<<': 11, '>>': 11, '+': 12, '-': 12, '*': 13, '/': 13, '%': 13,
};

/** gcc の書き方の字句の引用：記号は '…' token、名前は '…'、数・文字列は numeric constant など（expected ';' before 'return'・before ')' token） */
const quoteTok = (tk) => ({ num: 'numeric constant', str: 'string constant', chr: 'character constant' }[tk.t] ?? `'${tk.v}'${tk.t === 'op' ? ' token' : ''}`);

/** 文の種類（end を付けない） */
const STATEMENT_TYPES = new Set([
  'VariableDeclaration', 'ExpressionStatement', 'BlockStatement', 'IfStatement', 'WhileStatement', 'DoWhileStatement',
  'ForStatement', 'ForOfStatement', 'SwitchStatement', 'BreakStatement', 'ContinueStatement', 'ReturnStatement', 'EmptyStatement',
  'FunctionDeclaration', 'SwitchCase',
]);

/** 読むときの状態（typedef の名前・構造体のタグ・列挙の定数・マクロ） */
class Ctx {
  constructor(src, pm, lang = 'c') {
    this.src = src;
    this.pm = pm;
    this.lang = lang;
    this.usingStd = false;     // using namespace std;（C++）
    this.typedefs = new Map();
    this.stdTypedefs = new Map();   // std::size_t など（ADR-041）
    this.structs = new Map();
    this.enumConsts = new Map();
    this.macros = new Map();     // name → { params: string[]|null, body: token[] }
    this.includes = new Set();
    // テンプレート（ADR-018。台帳 XR-025）：名前 → { tparams, node }。関数テンプレートは静的な検査が型引数を決めてから実体を作る
    this.classTemplates = new Map();
    this.constInts = new Map();   // C++ の const int N = 5;・constexpr int N = 5;（配列の大きさ・case の値に使える。ADR-053）：名前 → { value（BigInt）, decl（宣言の節） }
    this.funcTemplates = new Map();
  }

  /**
   * 型パラメータの名前（T）を型に結び付けて fn を動かす（テンプレートの実体を作るとき。ADR-018）。T は typedef の名前と同じに
   * 引けるので、宣言・式の解析器・キャストがそのまま使える。終わったら元に戻す
   */
  withTypes(bindings, fn) {
    const saved = [...bindings.keys()].map(k => [k, this.typedefs.has(k), this.typedefs.get(k)]);
    for (const [k, v] of bindings) this.typedefs.set(k, v);
    const constInts = this.constInts;
    this.constInts = new Map(this.globalConstInts);   // テンプレートの中から見えるのは、関数の外の定数（ADR-053）
    try { return fn(); } finally {
      this.constInts = constInts;
      for (const [k, had, v] of saved) { if (had) this.typedefs.set(k, v); else this.typedefs.delete(k); }
    }
  }

  node(type, from, to, props = {}) {
    return { type, ...props, loc: this.pm.loc(from), end: STATEMENT_TYPES.has(type) ? null : this.pm.end(to), range: [from, to] };
  }

  syntaxError(message, pos, gcc = null) {
    return new CSyntaxError(message, this.pm.loc(pos), gcc);
  }

  unsupported(what, pos, whatEn) {
    return new CUnsupportedError(what, this.pm.loc(pos), whatEn);
  }

  /** 本物の標準ライブラリにはあるが、まだ対応していない名前（ADR-053） */
  existsButLater(what, pos, whatEn) {
    const [ja, en] = existsMessage(what, this.lang, whatEn);
    const err = this.syntaxError(ja, pos, en);
    err.unsupported = true;
    return err;
  }

  /**
   * 知らない型の名前が、本物の標準ライブラリの型か（ADR-053）。C++ は std:: を付けた名前か、using namespace std; があるとき。
   * 使えるヘッダーを含めていれば「まだ対応していません」のエラー、含めていなければ勧めるヘッダー、標準の名前でなければ null
   */
  libraryName(name, pos) {
    const plain = name.replace(/^std::/, '');
    const visible = this.lang === 'c' || this.usingStd || plain !== name || cTypeHeaders(plain);
    const headers = !visible ? null : this.lang === 'c' ? cTypeHeaders(plain) : cppNameHeaders(plain);
    if (!headers) return null;
    if (headers.some(h => this.includes.has(h))) return { error: this.existsButLater(name, pos, `'${name}'`) };
    return { header: headers[0] };
  }

  isTypeName(name) {
    return this.typedefs.has(name);
  }

  defineMacro(name, params, bodyText, pos) {
    let body;
    try { body = tokenize(bodyText); } catch (e) { throw this.syntaxError(e.message, pos, e.english); }
    this.macros.set(name, { params, body });
  }

  /** #include <header>（書いたままの名前）で使えるようになる size_t・int32_t など（ADR-041） */
  includeTypedefs(header) {
    const [plain, std] = headerTypedefs(this.lang, header);
    for (const n of plain) if (!this.typedefs.has(n)) this.typedefs.set(n, STD_TYPEDEF_TYPES.get(n));
    for (const n of std) this.stdTypedefs.set(n, STD_TYPEDEF_TYPES.get(n));
    // time_t（<time.h>・<ctime> など。glibc の x86-64 では long。ADR-053）
    if ((this.lang === 'cpp' && cppNameHeaders('time_t').includes(header)) || cTypeHeaders('time_t').includes(header)) {
      if (!this.typedefs.has('time_t')) this.typedefs.set('time_t', T.long);
      this.stdTypedefs.set('time_t', T.long);
    }
    // スレッドの段階 3（ADR-048）：structure.js の文の形の読み直しも、この名前を型として読む
    if (this.lang === 'c' && header === 'pthread.h') for (const [k, t] of Object.entries(PTHREAD_TYPES)) this.typedefs.set(k, t);
    if (this.lang === 'c' && header === 'stdatomic.h') for (const [k, t] of Object.entries(STDATOMIC_TYPES)) this.typedefs.set(k, atomicType(t));
  }

  include(header) {
    if (this.posixFeatures === undefined) this.posixFeatures = FEATURE_MACROS.some(m => this.macros.has(m));   // 最初の #include（ADR-048 段階 3 ★12）
    this.includes.add(header);
    // assert（ADR-051）：<assert.h> を読み込む所で NDEBUG が定義されていれば、assert は何もしない（読み込むたびに決まり直す）
    if (header === 'assert.h') this.assertOff = this.macros.has('NDEBUG');
    if (header === 'stdarg.h') this.typedefs.set('va_list', T.valist);   // 可変長引数（ADR-031）
    for (const [k, v] of Object.entries(HEADER_MACROS[header] ?? {})) {
      if (this.macros.has(k)) continue;
      // C++ では NULL は 0（void * は別のポインタに暗黙に変換できない）。bool・true・false は言語の語
      if (this.lang === 'cpp' && k === 'NULL') { this.defineMacro(k, null, '0', 0); continue; }
      if (this.lang === 'cpp' && header === 'stdbool.h') continue;
      this.defineMacro(k, null, v, 0);
    }
  }

  /** src の [from, to) の字句（マクロを展開したもの） */
  tokens(from, to) {
    let toks;
    try { toks = tokenize(this.src, from, to); } catch (e) {
      if (e instanceof LexError) throw e.later ? this.unsupported(e.later.ja, e.pos, e.later.en) : this.syntaxError(e.message, e.pos, e.english);
      throw e;
    }
    return this.expand(toks, new Set());
  }

  /** マクロの展開。展開した字句の位置は、マクロを使った所の位置にする */
  expand(toks, active) {
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      const tk = toks[i];
      const m = tk.t === 'id' && !active.has(tk.v) ? this.macros.get(tk.v) : null;
      if (!m) { out.push(tk); continue; }
      let from = tk.from, to = tk.to, body = m.body;
      if (m.params) {
        if (toks[i + 1]?.v !== '(') { out.push(tk); continue; }
        const args = [[]];
        let depth = 0, j = i + 2;
        for (; j < toks.length; j++) {
          const v = toks[j].v;
          if (v === '(') depth++;
          if (v === ')') { if (depth === 0) break; depth--; }
          if (v === ',' && depth === 0) { args.push([]); continue; }
          args[args.length - 1].push(toks[j]);
        }
        if (j >= toks.length) throw this.syntaxError(`マクロ ${tk.v} の呼び出しの「)」がありません`, tk.from, `unterminated argument list invoking macro "${tk.v}"`);
        to = toks[j].to;
        const argList = args.length === 1 && args[0].length === 0 && m.params.length === 0 ? [] : args;
        if (argList.length !== m.params.length) {
          throw this.syntaxError(`マクロ ${tk.v} の引数の数が合いません`, tk.from,
            `macro "${tk.v}" ${argList.length > m.params.length ? 'passed' : 'requires'} ${m.params.length} arguments, but ${argList.length > m.params.length ? 'takes just' : 'only'} ${argList.length > m.params.length ? m.params.length : argList.length}${argList.length > m.params.length ? '' : ' given'}`);
        }
        // 引数は、置き換える前に展開する（D(D(1)) の内側の D。置き換えた後では、同じマクロは展開しない決まりなので残ってしまう。XR-083）
        const expandedArgs = argList.map(a => this.expand(a, active));
        body = body.flatMap(b => (b.t === 'id' && m.params.includes(b.v) ? expandedArgs[m.params.indexOf(b.v)] : [b]));
        i = j;
      }
      const sub = this.expand(body.map(b => ({ ...b, from, to, macro: true })), new Set([...active, tk.v]));
      out.push(...sub);
    }
    return out;
  }
}

// ── 式 ─────────────────────────────────────────────────────────────────────────

/**
 * 字句の列から式を読む（優先順位による構文解析）。C の演算子の優先順位と結合の向き：
 * 後置（[] () . -> ++ --）> 前置（- + ! ~ * & ++ -- sizeof キャスト）> * / % > + - > << >> > < > <= >= > == != > & > ^ > | > && > || > ?: > 代入 > ,
 */
class ExprParser {
  /** endTok：式のあとの字句（文の終わりの ; など）。式が途中で終わったときの説明に使う */
  constructor(ctx, toks, endPos, endTok = null) {
    this.ctx = ctx;
    this.toks = toks;
    this.i = 0;
    this.endPos = endPos;
    this.endTok = endTok;
  }

  /** 式が途中で終わったときの「… の前」 */
  endDesc() {
    return this.endTok ? `before ${quoteTok(this.endTok)}` : 'at end of input';
  }

  peek(k = 0) { return this.toks[this.i + k]; }
  /** 直前の字句の終わり（gcc は「… の前に ; がない」を、前の字句の直後で知らせる） */
  prevEnd() { return this.i > 0 ? this.toks[this.i - 1].to - 1 : this.posHere(); }
  next() { return this.toks[this.i++]; }
  at(v) { return this.peek()?.v === v && this.peek().t === 'op'; }
  posHere() { return this.peek()?.from ?? this.endPos; }

  expect(v) {
    if (!this.at(v)) {
      const tk = this.peek();
      throw this.ctx.syntaxError(`「${v}」が必要です`, this.prevEnd(), `expected '${v}' ${tk ? `before ${quoteTok(tk)}` : this.endDesc()}`);
    }
    return this.next();
  }

  node(type, from, to, props) {
    // ブロックの中の using namespace std; が効いている所の名前（XR-085）。静的な検査は、プログラムの先頭の using と同じに扱う
    if (type === 'Identifier' && this.ctx.localUsingStd) props = { ...props, usingStd: true };
    return this.ctx.node(type, from, to, props);
  }

  /** 式全体（コンマ演算子を含む）を読み、字句が残ったらエラーにする */
  parseAll() {
    if (!this.peek()) throw this.ctx.syntaxError('式がありません', this.endPos, 'expected expression');
    const e = this.parseExpr(1);
    if (this.peek()) {
      const tk = this.peek();
      throw this.ctx.syntaxError(`「${tk.v}」の前に演算子か「;」が必要です`, this.prevEnd(), `expected ';' before ${quoteTok(tk)}`);
    }
    return e;
  }

  parseExpr(minPrec) {
    let left = this.parseUnary();
    for (;;) {
      const tk = this.peek();
      if (!tk || tk.t !== 'op') break;
      const op = tk.v;
      if (op === ',' && minPrec <= 1) {
        this.next();
        const exprs = left.type === 'SequenceExpression' && !left.paren ? [...left.expressions] : [left];
        exprs.push(this.parseExpr(2));
        left = this.node('SequenceExpression', left.range[0], exprs.at(-1).range[1], { expressions: exprs });
        continue;
      }
      if (ASSIGN_OPS.has(op) && minPrec <= 2) {
        this.next();
        const right = this.parseExpr(2);
        left = this.node('AssignmentExpression', left.range[0], right.range[1], { operator: op, left, right, opRange: [tk.from, tk.to] });
        continue;
      }
      if (op === '?' && minPrec <= 3) {
        this.next();
        const consequent = this.parseExpr(1);
        this.expect(':');
        const alternate = this.parseExpr(3);
        left = this.node('ConditionalExpression', left.range[0], alternate.range[1], { test: left, consequent, alternate });
        continue;
      }
      const p = BIN_PREC[op];
      if (!p || p < minPrec) break;
      this.next();
      const right = this.parseExpr(p + 1);
      const type = op === '&&' || op === '||' ? 'LogicalExpression' : 'BinaryExpression';
      left = this.node(type, left.range[0], right.range[1], { operator: op, left, right });
    }
    return left;
  }

  /** ( の次が型の名前か（キャスト・sizeof(型)） */
  typeAhead(k = 1) {
    const tk = this.peek(k);
    if (tk?.t === 'id' && this.ctx.lang === 'cpp' && this.ctx.usingStd && (TEMPLATES.has(tk.v) || tk.v === 'string')) return true;
    if (this.stdTypedefAt(k)) return true;   // (std::size_t)x（ADR-041）
    if (tk?.t === 'id' && this.ctx.typedefs.get(tk.v) === T.thread && this.peek(k + 1)?.v === '::') return false;   // (thread::hardware_concurrency())（ADR-048）
    return !!tk && tk.t === 'id' && (this.isTypeWord(tk.v) || this.ctx.isTypeName(tk.v) || (this.ctx.classTemplates.has(tk.v) && this.peek(k + 1)?.v === '<'));
  }

  /** k 番目からの字句が、型の並び（名前・*・&・,・::・入れ子の < >）のあと > で閉じるか（greater<int>・less<pair<int, int>>） */
  closesAngle(k) {
    for (let depth = 1; ; k++) {
      const tk = this.peek(k);
      if (!tk) return false;
      if (tk.t === 'id' || tk.t === 'op' && ['*', '&', ',', '::'].includes(tk.v)) continue;
      if (tk.t === 'op' && tk.v === '<') { depth++; continue; }
      if (tk.t === 'op' && (tk.v === '>' || tk.v === '>>')) { depth -= tk.v.length; if (depth <= 0) return true; continue; }
      return false;
    }
  }

  /** k 番目からの字句が std::size_t などか（ADR-041） */
  stdTypedefAt(k) {
    return this.ctx.lang === 'cpp' && this.peek(k)?.v === 'std' && this.peek(k + 1)?.v === '::' && this.ctx.stdTypedefs.has(this.peek(k + 2)?.v);
  }

  /** 型の語（int・struct など。C++ では bool も） */
  isTypeWord(v) {
    return TYPE_WORDS.has(v) || (this.ctx.lang === 'cpp' && v === 'bool');
  }

  parseUnary() {
    const tk = this.peek();
    if (!tk) throw this.ctx.syntaxError('式がありません', this.endPos, `expected expression${this.endTok ? ` ${this.endDesc()}` : ''}`);
    // ラベルのアドレス &&名前（GNU の拡張。ADR-049 ★4 案 a）
    if (tk.t === 'op' && tk.v === '&&' && this.peek(1)?.t === 'id') throw this.ctx.unsupported('ラベルのアドレス（&&名前）', tk.from, 'the address of a label (&&label)');
    if (tk.t === 'op') {
      if (tk.v === '(' && this.typeAhead()) {
        this.next();
        const targetType = this.parseTypeName();
        this.expect(')');
        if (this.at('{')) throw this.ctx.unsupported('複合リテラル（(型){ … }）', tk.from, 'compound literals');
        const argument = this.parseUnary();
        return this.node('CastExpression', tk.from, argument.range[1], { targetType, argument });
      }
      if (['-', '+', '!', '~', '*', '&'].includes(tk.v)) {
        this.next();
        const argument = this.parseUnary();
        return this.node('UnaryExpression', tk.from, argument.range[1], { operator: tk.v, prefix: true, argument });
      }
      if (tk.v === '++' || tk.v === '--') {
        this.next();
        const argument = this.parseUnary();
        return this.node('UpdateExpression', tk.from, argument.range[1], { operator: tk.v, prefix: true, argument });
      }
    }
    if (this.ctx.lang === 'cpp' && tk.t === 'id' && tk.v === 'new') {
      // new T・new T(値)・new T[n]（ADR-009 の追記 5a）
      this.next();
      {   // new std::runtime_error("…")（標準の例外を new で作る。XR-085）：まだ（値で投げる throw std::runtime_error("…") は使える）
        const exc = this.peek()?.v === 'std' && this.peek(1)?.v === '::' ? this.peek(2) : this.ctx.usingStd ? this.peek() : null;
        if (exc?.t === 'id' && (EXCEPTIONS[exc.v] || EXC_HEADERS[exc.v])) {
          throw this.ctx.unsupported(`new で標準の例外（std::${exc.v}）を作ること（throw std::${exc.v}("…") のように、値で投げます）`, tk.from, `creating a std::${exc.v} with new`);
        }
      }
      const allocType = this.parseTypeName({ noArray: true });
      let count = null, init = null, to = this.toks[this.i - 1].to;
      if (this.at('[')) {
        this.next();
        count = this.parseExpr(1);
        to = this.expect(']').to;
      } else if (this.at('(') || this.at('{')) {
        // new T(値)・new Point{1, 2}（{ } はコンストラクタのない構造体なら、フィールドを順に）
        const open = this.next();
        const close = open.v === '(' ? ')' : '}';
        init = [];
        if (!this.at(close)) do init.push(this.parseExpr(2)); while (this.at(',') && this.next());
        to = this.expect(close).to;
        return this.node('NewExpression', tk.from, to, { allocType, count, init, brace: open.v === '{' });
      }
      return this.node('NewExpression', tk.from, to, { allocType, count, init });
    }
    if (this.ctx.lang === 'cpp' && tk.t === 'id' && tk.v === 'delete') {
      this.next();
      let isArray = false;
      if (this.at('[')) { this.next(); this.expect(']'); isArray = true; }
      const argument = this.parseUnary();
      return this.node('DeleteExpression', tk.from, argument.range[1], { isArray, argument });
    }
    if (tk.t === 'id' && tk.v === 'sizeof') {
      this.next();
      if (this.at('(') && this.typeAhead()) {
        this.next();
        const argType = this.parseTypeName();
        const close = this.expect(')');
        return this.node('SizeofExpression', tk.from, close.to, { argType, argument: null });
      }
      const argument = this.parseUnary();
      return this.node('SizeofExpression', tk.from, argument.range[1], { argType: null, argument });
    }
    return this.parsePostfix(this.parsePrimary());
  }

  parsePostfix(e) {
    for (;;) {
      const tk = this.peek();
      if (!tk || tk.t !== 'op') return e;
      if (tk.v === '[') {
        this.next();
        // m[{1, 2}]（map の pair・構造体のキー。ADR-044）：{ } の並びを読む（map でない [ ] の { } は、静的な検査が「まだ」と言う）
        const property = this.ctx.lang === 'cpp' && this.at('{') ? this.parseInitializer() : this.parseExpr(1);
        const close = this.expect(']');
        e = this.node('MemberExpression', e.range[0], close.to, { object: e, property, computed: true });
      } else if (tk.v === '(') {
        this.next();
        const args = [];
        if (!this.at(')')) {
          do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
        }
        const close = this.expect(')');
        e = this.node('CallExpression', e.range[0], close.to, { callee: e, arguments: args });
      } else if (tk.v === '.' || tk.v === '->') {
        this.next();
        const name = this.peek();
        if (name?.t !== 'id') throw this.ctx.syntaxError(`「${tk.v}」のあとにフィールドの名前が必要です`, this.posHere(), `expected identifier before ${name ? quoteTok(name) : 'end of input'}`);
        this.next();
        const property = this.node('Identifier', name.from, name.to, { name: name.v });
        e = this.node('MemberExpression', e.range[0], name.to, { object: e, property, computed: false, arrow: tk.v === '->' });
      } else if (tk.v === '++' || tk.v === '--') {
        this.next();
        e = this.node('UpdateExpression', e.range[0], tk.to, { operator: tk.v, prefix: false, argument: e });
      } else {
        return e;
      }
    }
  }

  parsePrimary() {
    let tk = this.next();
    switch (tk.t) {
      case 'id':
        // va_arg(ap, int)：2 つ目は型（<stdarg.h> のマクロ。ADR-031）。呼び出しの形にして、型を vaType に持たせる
        if (tk.v === 'va_arg' && this.ctx.includes.has('stdarg.h') && this.at('(')) return this.vaArg(tk);
        // テンプレート（ADR-018）：Stack<int>()・Stack<int>{…}（作る式）、maxOf<double>(…)（型引数を書いた呼び出し）
        if (this.ctx.lang === 'cpp' && this.at('<') && this.ctx.classTemplates.has(tk.v)) {
          const type = this.ctx.converter.instantiateClass(tk.v, this.typeArgList(), tk.from);
          if (!this.at('(') && !this.at('{')) throw this.ctx.syntaxError(`${typeName(type)} のあとには ( か { が必要です`, this.posHere(), `expected primary-expression before ${this.peek() ? quoteTok(this.peek()) : 'end of input'}`);
          const open = this.next();
          const close = open.v === '(' ? ')' : '}';
          const args = [];
          if (!this.at(close)) do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
          const end = this.expect(close);
          return this.node('ConstructExpression', tk.from, end.to, { ctype: type, args, brace: open.v === '{' });
        }
        if (this.ctx.lang === 'cpp' && this.at('<') && this.ctx.funcTemplates.has(tk.v) && !this.ctx.isTypeName(tk.v)) {
          const templateArgs = this.typeArgList();
          return this.node('Identifier', tk.from, this.toks[this.i - 1].to, { name: tk.v, templateArgs });
        }
        // Range::Iter{1}・List::Iterator(p)：クラスの中のクラスの名前（ADR-039）。名前をつなげて 1 つの型の名前として読む
        while (this.ctx.lang === 'cpp' && this.at('::') && this.peek(1)?.t === 'id' && this.ctx.structs.get(`${tk.v}::${this.peek(1).v}`)?.enclosing) {
          this.next();
          const inner = this.next();
          tk = { ...tk, v: `${tk.v}::${inner.v}`, to: inner.to };   // 字句そのものは書き換えない（読み直すことがある）
        }
        if (this.ctx.lang === 'cpp' && this.ctx.typedefs.get(tk.v)?.cls && (this.at('(') || this.at('{'))) {
          // Counter(5)・Counter{1, 2}：クラスのオブジェクトを作る式（ADR-009 の追記 5b）
          const open = this.next();
          const close = open.v === '(' ? ')' : '}';
          const args = [];
          if (!this.at(close)) do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
          const end = this.expect(close);
          return this.node('ConstructExpression', tk.from, end.to, { ctype: this.ctx.typedefs.get(tk.v), args, brace: open.v === '{' });
        }
        if (this.ctx.lang === 'cpp' && tk.v === 'string' && this.ctx.usingStd && !this.ctx.typedefs.has('string') && (this.at('(') || this.at('{'))) return this.stringConstruct(tk);
        if (this.ctx.lang === 'cpp' && tk.v === 'string' && this.ctx.usingStd && !this.ctx.typedefs.has('string') && this.at('::') && this.peek(1)?.v === 'npos') return this.npos(tk);
        // thread(f, 1)・milliseconds(100)（using namespace std;・std::chrono; で引ける型の名前。ADR-048）
        if (this.ctx.lang === 'cpp' && ['thread', 'mutex', 'lock', 'duration'].includes(this.ctx.typedefs.get(tk.v)?.kind) && (this.at('(') || this.at('{'))) return this.threadConstruct(tk, this.ctx.typedefs.get(tk.v));
        if (this.ctx.lang === 'cpp' && (tk.v === 'this_thread' || tk.v === 'chrono' || tk.v === 'launch') && this.ctx.usingStd && this.at('::') && this.peek(1)?.t === 'id') return this.stdNested(tk, tk.v);
        if (this.isTypeWord(tk.v) || this.ctx.isTypeName(tk.v)) {
          // int (*row)[3] = m;（配列へのポインタ）・int (*f)(int);：@lezer/cpp は式の文と読む
          if (this.at('(') && this.peek(1)?.v === '*') {
            throw this.ctx.unsupported('かっこの付いた宣言（配列へのポインタ int (*p)[3]・関数へのポインタ）', tk.from, 'parenthesized declarators');
          }
          // int(x)・double(m)（関数形式のキャスト。C++。数の型の 1 語だけ。ADR-015）
          if (this.ctx.lang === 'cpp' && this.isTypeWord(tk.v) && this.at('(')) {
            const type = specifierType(this.ctx, [{ t: 'word', v: tk.v, from: tk.from }], tk.from);
            if (isArith(type)) {
              this.next();
              const argument = this.parseExpr(1);
              const close = this.expect(')');
              return this.node('CastExpression', tk.from, close.to, { targetType: type, argument, castStyle: 'functional' });
            }
          }
          // T(2.0)・Real(x)（型パラメータ・typedef の名前での関数形式のキャスト。数の型だけ。XR-085）
          if (this.ctx.lang === 'cpp' && this.at('(') && this.ctx.isTypeName(tk.v) && isArith(this.ctx.typedefs.get(tk.v))) {
            this.next();
            const argument = this.parseExpr(1);
            const close = this.expect(')');
            return this.node('CastExpression', tk.from, close.to, { targetType: this.ctx.typedefs.get(tk.v), argument, castStyle: 'functional' });
          }
          // Animal::describe()（基底クラスのメンバー関数を、クラスの名前を付けて呼ぶ。Phase 7）
          if (this.ctx.lang === 'cpp' && this.ctx.typedefs.get(tk.v)?.cls && this.at('::') && this.peek(1)?.t === 'id') {
            this.next();
            const name = this.next();
            return this.node('Identifier', tk.from, name.to, { name: name.v, qualifier: this.ctx.typedefs.get(tk.v) });
          }
          if (this.ctx.typedefs.get(tk.v) === T.thread && this.at('::')) throw this.ctx.unsupported(`std::thread::${this.peek(1)?.v ?? ''}`, tk.from, `std::thread::${this.peek(1)?.v ?? ''}`);   // thread::hardware_concurrency()（ADR-048）
          throw this.ctx.syntaxError(`型の名前 ${tk.v} は、ここには書けません`, tk.from, `expected expression before '${tk.v}'`);
        }
        if (this.ctx.lang === 'cpp') {
          if (tk.v === 'this') return this.node('ThisExpression', tk.from, tk.to, {});
          if (tk.v === 'true' || tk.v === 'false') return this.node('Literal', tk.from, tk.to, { value: tk.v === 'true', raw: tk.v, ctype: T.bool });
          if (tk.v === 'nullptr') return this.node('Literal', tk.from, tk.to, { value: 0, raw: tk.v, ctype: T.int, isNullptr: true });
          // std::cout（名前空間 std の名前）
          // ios::fixed・ios::app・ios_base::left（書式・開き方の印）はまだ（操作子 fixed・left などを使う。ADR-052 ★1）
          const iosAt = tk.v === 'std' && this.at('::') && this.peek(2)?.v === '::' ? this.peek(1) : this.at('::') ? tk : null;
          if (this.ctx.lang === 'cpp' && iosAt && (iosAt.v === 'ios' || iosAt.v === 'ios_base') && !this.ctx.isTypeName(iosAt.v)) {
            throw this.ctx.unsupported(`${iosAt.v}:: の印（${iosAt.v}::fixed・${iosAt.v}::app など。書式は操作子 fixed・left・hex などで変えます）`, tk.from, `'std::${iosAt.v}' flags`);
          }
          if (tk.v === 'std' && this.at('::')) {
            this.next();
            const name = this.next();
            if (name?.t !== 'id') throw this.ctx.syntaxError('std:: のあとに名前が必要です', tk.to, "expected unqualified-id before ';' token");
            if ((name.v === 'make_unique' || name.v === 'make_shared') && this.at('<')) return this.makeSmart(tk, name.v);   // ADR-046
            // std::this_thread::sleep_for・std::chrono::milliseconds(100)・std::thread(f)（ADR-048）
            if ((name.v === 'this_thread' || name.v === 'chrono' || name.v === 'launch') && this.at('::') && this.peek(1)?.t === 'id') return this.stdNested(tk, name.v);
            // std::numeric_limits<int>・std::vectr<int>()（ADR-053）
            if (this.at('<') && !TEMPLATES.has(name.v) && !CMP_TEMPLATES.has(name.v) && (this.peek(1)?.v === '>' || (this.peek(1)?.t === 'id' && (this.isTypeWord(this.peek(1).v) || this.ctx.isTypeName(this.peek(1).v) || this.peek(1).v === 'std')))) {
              const lib = this.ctx.libraryName(`std::${name.v}`, tk.from);
              if (lib?.error) throw lib.error;
              throw this.ctx.syntaxError(`std::${name.v} は${lib ? `、<${lib.header}> を #include すると使えます` : '標準ライブラリにありません（つづりを確かめてください）'}`, name.from, `'${name.v}' is not a member of 'std'`);
            }
            if (THREAD_TYPES[name.v] && (this.at('(') || this.at('{'))) return this.threadConstruct(tk, threadStdType(this.ctx, name.v, name.from));
            if (TEMPLATES.has(name.v) && this.at('<')) return this.templateConstruct(tk, name.v);
            if (EXCEPTIONS[name.v] && this.at('(')) return this.excConstruct(tk, name.v);
            if (name.v === 'string' && (this.at('(') || this.at('{'))) return this.stringConstruct(tk);
            if (name.v === 'string' && this.at('::') && this.peek(1)?.v === 'npos') return this.npos(tk);
            return this.node('Identifier', tk.from, name.to, { name: name.v, std: true });
          }
          // static_cast<int>(x)（数の型へのキャストだけ。ADR-015）
          if (tk.v === 'static_cast' && this.at('<')) {
            this.next();
            const type = this.parseTypeName();
            this.expect('>');
            if (!isArith(type)) throw this.ctx.unsupported(`数の型でない型（${typeName(type)}）への static_cast`, tk.from, `static_cast to '${typeName(type)}'`);
            this.expect('(');
            const argument = this.parseExpr(1);
            const close = this.expect(')');
            return this.node('CastExpression', tk.from, close.to, { targetType: type, argument, castStyle: 'static_cast' });
          }
          // get<0>(p)（<tuple>・<utility> の get。ADR-033）：まだ
          if (tk.v === 'get' && this.ctx.usingStd && this.at('<') && this.peek(1)?.t === 'num') throw this.ctx.unsupported('get<番号>(…)（p.first・p.second と書きます）', tk.from, 'std::get');
          // make_unique<Node>(1)・make_shared<int>(5)（ADR-046）：new と同じ式にして、スマートポインタの印を付ける
          if ((tk.v === 'make_unique' || tk.v === 'make_shared') && this.ctx.usingStd && this.at('<')) return this.makeSmart(tk, tk.v);
          // greater<int>()・make_pair<…> など、対応していないテンプレート（< のすぐあとが型の名前）
          // （i < int(n)・x < unsigned(y) は比較。型のあとが > でなければ、テンプレートではない。台帳 XR-070 で見つけた）
          if (this.at('<') && this.peek(1)?.t === 'id' && (this.isTypeWord(this.peek(1).v) || this.ctx.isTypeName(this.peek(1).v) || this.peek(1).v === 'string') && !TEMPLATES.has(tk.v) && this.closesAngle(1)) {
            // greater<int>()・less<int>() は、入れ物の型引数にだけ使える（ADR-034）
            const lib = CMP_TEMPLATES.has(tk.v) ? null : this.ctx.libraryName(tk.v, tk.from);
            if (lib?.error) throw lib.error;
            if (lib || !(CMP_TEMPLATES.has(tk.v) || this.ctx.funcTemplates.has(tk.v))) {
              throw this.ctx.syntaxError(`${tk.v} が宣言されていません（${lib ? `${tk.v} を使うには、<${lib.header}> を #include します` : 'つづりを確かめてください'}）`, tk.from, `'${tk.v}' was not declared in this scope`);
            }
            throw this.ctx.unsupported(`テンプレート ${tk.v}<…>`, tk.from, `the template ${tk.v}<…>`);
          }
          // runtime_error("x")（標準の例外を作る式。ADR-009 の追記 5c）
          if (EXCEPTIONS[tk.v] && this.ctx.usingStd && this.at('(')) return this.excConstruct(tk, tk.v);
          // vector<int>(2)・vector<int>{1, 2}（作る式。ADR-009 の追記 5c）
          if (TEMPLATES.has(tk.v) && this.ctx.usingStd && this.at('<')) return this.templateConstruct(tk, tk.v);
        }
        return this.node('Identifier', tk.from, tk.to, { name: tk.v });
      case 'num': return this.numberLiteral(tk);
      case 'chr': return this.charLiteral(tk);
      case 'str': {
        // 並べた文字列は 1 つにつなぐ（"ab" "cd"）
        let codes = this.strBody(tk);
        let to = tk.to;
        const raws = [tk.v];
        while (this.peek()?.t === 'str') {
          const s = this.next();
          codes = codes.concat(this.strBody(s));
          to = s.to;
          raws.push(s.v);
        }
        return this.node('Literal', tk.from, to, { value: codes, raw: raws.join(' '), ctype: array(T.char, codes.length + 1), isString: true });
      }
      case 'op':
        if (tk.v === '[' && this.ctx.lambdas?.has(tk.from)) {
          // ラムダ式（Phase 6b）：木の節から変換し、その範囲の字句を読み飛ばす
          const n = this.ctx.lambdas.get(tk.from);
          while (this.peek() && this.peek().from < n.to) this.next();
          return this.ctx.converter.lambda(n);
        }
        if (tk.v === '(') {
          const e = this.parseExpr(1);
          const close = this.expect(')');
          // かっこの範囲を式の範囲にする（式評価のビューで (a + b) の全体を指す）
          return { ...e, loc: this.ctx.pm.loc(tk.from), end: this.ctx.pm.end(close.to), range: [tk.from, close.to], paren: true };
        }
        if (tk.v === '{' && this.ctx.lang === 'cpp') { this.i--; return this.parseInitializer(); }   // return {1, 2};・f({1, 2})（どこで使えるかは静的な検査が決める。ADR-033）
        if (tk.v === '{') throw this.ctx.syntaxError('{ … } はここには書けません（配列・構造体の初期化だけで使えます）', tk.from, `expected expression before '{' token`);
        // ::toupper（グローバルの名前を指す ::）：g++ は通す。まだ（前は誤った構文エラーだった。ADR-045 で見つけた）
        if (tk.v === '::' && this.ctx.lang === 'cpp' && this.peek()?.t === 'id') throw this.ctx.unsupported('名前の前の ::（::toupper など、グローバルの名前を指す書き方）', tk.from, "the global scope prefix '::'");
        throw this.ctx.syntaxError(`「${tk.v}」の前に式が必要です`, tk.from, `expected expression before ${quoteTok(tk)}`);
    }
    throw this.ctx.syntaxError('式が正しくありません', tk.from, 'expected expression');
  }

  /** std::this_thread::sleep_for（名前を this_thread::sleep_for にする）・std::chrono::milliseconds(100)（作る式）。start は std か this_thread・chrono（ADR-048） */
  stdNested(start, ns) {
    this.next();
    const name = this.next();
    if (ns === 'chrono') {
      const type = threadStdType(this.ctx, `chrono::${name.v}`, name.from);
      if (!type) throw this.ctx.unsupported(`std::chrono::${name.v}`, start.from, `std::chrono::${name.v}`);
      if (!this.at('(') && !this.at('{')) throw this.ctx.syntaxError(`chrono::${name.v} のあとには ( か { が必要です`, this.posHere(), `expected primary-expression before ${this.peek() ? quoteTok(this.peek()) : 'end of input'}`);
      return this.threadConstruct(start, type);
    }
    if (ns === 'launch') {   // std::launch::async・launch::deferred（ADR-048 段階 2。std::async の起動の仕方）
      if (!this.ctx.includes.has('future')) throw this.ctx.syntaxError('std::launch を使うには #include <future> が必要です', start.from, "'std::launch' has not been declared");
      if (name.v !== 'async' && name.v !== 'deferred') throw this.ctx.syntaxError(`std::launch には ${name.v} はありません（async か deferred）`, name.from, `'${name.v}' is not a member of 'std::launch'`);
      return this.node('Literal', start.from, name.to, { value: name.v === 'async' ? 1 : 2, raw: `launch::${name.v}`, ctype: T.launch });
    }
    return this.node('Identifier', start.from, name.to, { name: `this_thread::${name.v}`, std: true });
  }

  /** thread(f, 1)・std::chrono::seconds(1)・mutex()：一時的な値を作る式（ADR-048） */
  threadConstruct(start, type) {
    const open = this.next();
    const close = open.v === '(' ? ')' : '}';
    const args = [];
    if (!this.at(close)) do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
    const end = this.expect(close);
    return this.node('ConstructExpression', start.from, end.to, { ctype: type, args, brace: open.v === '{' });
  }

  /** string()・string("ab")・string{s}：一時的な string を作る式 */
  stringConstruct(start) {
    const open = this.next();
    const close = open.v === '(' ? ')' : '}';
    const args = [];
    if (!this.at(close)) do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
    const end = this.expect(close);
    return this.node('ConstructExpression', start.from, end.to, { ctype: T.string, args, brace: open.v === '{' });
  }

  /** vector<int>(…)・vector<int>{…}：テンプレートの型を読み、作る式にする */
  templateConstruct(start, name) {
    const type = this.templateArgs(name);
    if (!this.at('(') && !this.at('{')) throw this.ctx.syntaxError(`${name}<…> のあとには ( か { が必要です`, this.posHere(), `expected primary-expression before ${this.peek() ? quoteTok(this.peek()) : 'end of input'}`);
    const open = this.next();
    const close = open.v === '(' ? ')' : '}';
    const args = [];
    if (!this.at(close)) do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
    const end = this.expect(close);
    return this.node('ConstructExpression', start.from, end.to, { ctype: type, args, brace: open.v === '{' });
  }

  /** make_unique<T>(引数)・make_shared<T>(引数)（ADR-046）：new T(引数) と同じ式に、作るスマートポインタの種類の印を付ける */
  makeSmart(start, name) {
    this.expect('<');
    const at = this.posHere();
    const allocType = this.parseTypeName({ noArray: true });
    if (this.at('[')) throw this.ctx.unsupported(`配列を作る ${name}<${typeName(allocType)}[]>（vector を使います）`, at, `std::${name} of an array`);
    this.closeAngle();
    if (!this.at('(')) throw this.ctx.syntaxError(`${name}<…> のあとには ( が必要です`, this.posHere(), `expected '(' before ${this.peek() ? quoteTok(this.peek()) : 'end of input'}`);
    this.next();
    const init = [];
    if (!this.at(')')) do init.push(this.parseExpr(2)); while (this.at(',') && this.next());
    const end = this.expect(')');
    return this.node('NewExpression', start.from, end.to, { allocType, count: null, init, smart: name === 'make_unique' ? 'unique' : 'shared' });
  }

  /** runtime_error("メッセージ")：標準の例外を作る式 */
  excConstruct(start, name) {
    if (EXC_HEADERS[name]) throw this.ctx.unsupported(`std::${name} を自分で作ること（ライブラリが投げたものを catch で捕まえられます）`, start.from, `constructing a std::${name}`);   // ADR-048 ★10
    this.expect('(');
    const args = [];
    if (!this.at(')')) do args.push(this.parseExpr(2)); while (this.at(',') && this.next());
    const end = this.expect(')');
    return this.node('ConstructExpression', start.from, end.to, { ctype: EXCEPTIONS[name], args, brace: false });
  }

  /** テンプレートの型引数の並び < 型, 型 > を読む（ADR-018） */
  typeArgList() {
    this.expect('<');
    const types = [];
    do types.push(this.parseTypeName({ noArray: true })); while (this.at(',') && this.next());
    this.closeAngle();
    return types;
  }

  /** < 型 > を読む（>> は 2 つの > に分ける） */
  templateArgs(name) {
    this.expect('<');
    const constFirst = name === 'pair' && this.peek()?.v === 'const';   // pair<const string, int>（map の要素の型。ADR-033）
    const at = this.posHere();
    const args = [];
    do {
      args.push(this.parseTypeName({ noArray: true }));
      if (name.endsWith('_ptr') && this.at('[')) throw this.ctx.unsupported(`配列を持つ ${name}<${typeName(args.at(-1))}[]>（vector を使います）`, at, `std::${name} of an array`);
    } while (this.at(',') && this.next());
    this.closeAngle();
    templateHeader(this.ctx, name, at);
    return stdTemplate(name, args, (ja, en, unsupported) => (unsupported ? this.ctx.unsupported(ja, at, en) : this.ctx.syntaxError(ja, at, en)), constFirst);
  }

  closeAngle() {
    const tk = this.peek();
    if (tk?.t === 'op' && tk.v === '>>') {   // vector<vector<int>>：1 つ目の > だけ使い、残りの > を置いておく
      this.toks[this.i] = { ...tk, v: '>', from: tk.from + 1 };
      return;
    }
    this.expect('>');
  }

  strBody(tk) {
    try { return unescape(tk.v.slice(1, -1), tk.from, this.ctx.lang); } catch (e) { throw e.later ? this.ctx.unsupported(e.later.ja, tk.from, e.later.en) : this.ctx.syntaxError(e.message, tk.from, e.english); }
  }

  charLiteral(tk) {
    const codes = this.strBody(tk);
    if (codes.length === 0) throw this.ctx.syntaxError("文字（'…'）の中が空です", tk.from, 'empty character constant');
    // 'a' の型は int。1 バイトの char の値（符号付き）。2 文字以上は gcc と同じく上の桁から詰める
    let v = 0;
    for (const c of codes) v = ((v << 8) | c) | 0;
    if (codes.length === 1) v = (codes[0] << 24) >> 24;
    // C++ では 'a' の型は char（cout << 'a' は文字を書く）。2 文字以上は int のまま
    const ctype = this.ctx.lang === 'cpp' && codes.length === 1 ? T.char : T.int;
    return this.node('Literal', tk.from, tk.to, { value: ctype === T.char ? new CChar(v) : v, raw: tk.v, ctype, isChar: true });
  }

  numberLiteral(tk) {
    const raw = this.ctx.lang === 'cpp' ? tk.v.replace(/(?<=[0-9a-fA-F])'(?=[0-9a-fA-F])/g, '') : tk.v;   // 1'000'000（C++14 の桁の区切り。ADR-053）
    const ud = raw.match(/^([0-9]+)(ms|us|ns|min|h|s)$/);   // 100ms・2s（chrono の時間のリテラル。ADR-048）
    if (ud) {
      if (this.ctx.lang !== 'cpp' || !(this.ctx.usingStd || this.ctx.chronoLiterals)) {
        throw this.ctx.syntaxError(`数の書き方が正しくありません（${raw}）`, tk.from, this.ctx.lang === 'cpp' ? `unable to find numeric literal operator 'operator""${ud[2]}'` : `invalid suffix "${ud[2]}" on integer constant`);
      }
      const unit = CHRONO_SUFFIX[ud[2]];
      if (!unit) throw this.ctx.unsupported(`時間のリテラル ${raw}（分・時間。ms・s・us・ns が使えます）`, tk.from, `the literal suffix '${ud[2]}'`);
      return this.node('Literal', tk.from, tk.to, { value: Number(ud[1]), raw, ctype: threadStdType(this.ctx, `chrono::${unit}`, tk.from) });
    }
    const isHex = /^0[xX]/.test(raw);
    if (!isHex && /[.eE]/.test(raw) || isHex && /[.pP]/.test(raw)) {
      const m = raw.match(/^(.*?)([fFlL]?)$/);
      const hx = isHex && m[1].match(/^0[xX]([0-9a-fA-F]*)\.?([0-9a-fA-F]*)[pP]([+-]?[0-9]+)$/);   // 0x1.8p3（16 進の浮動小数点数。ADR-053）
      const v = hx && hx[1] + hx[2] ? parseInt(hx[1] + hx[2], 16) * 2 ** (Number(hx[3]) - 4 * hx[2].length) : Number(m[1]);
      if (Number.isNaN(v)) throw this.ctx.syntaxError(`数の書き方が正しくありません（${raw}）`, tk.from, `invalid suffix on floating constant`);
      const ctype = /[fF]/.test(m[2]) ? T.float : T.double;
      return this.node('Literal', tk.from, tk.to, { value: ctype === T.float ? Math.fround(v) : v, raw, ctype });
    }
    const m = raw.match(/^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[0-7]*|[1-9][0-9]*)([uU]?(?:ll|LL|l|L)?[uU]?)$/);   // 0b101（C++14。C でも gcc は通す。ADR-053）
    const oct = raw.match(/^0[0-7]*([89])[0-9]*[uUlL]*$/);
    if (!m && oct) {
      throw this.ctx.syntaxError(`0 で始まる数は 8 進数なので、${oct[1]} は使えません（${raw}。10 進数なら先頭の 0 を取ります）`, tk.from, `invalid digit "${oct[1]}" in octal constant`);
    }
    if (!m) throw this.ctx.syntaxError(`数の書き方が正しくありません（${raw}）`, tk.from, `invalid suffix "${raw.replace(/^[0-9a-fA-Fx]+/, '')}" on integer constant`);
    const digits = m[1];
    const isBin = /^0[bB]/.test(digits);
    const big = isHex ? BigInt(digits) : digits.length > 1 && digits[0] === '0' ? BigInt(isBin ? digits : `0o${digits.slice(1)}`) : BigInt(digits);
    const suf = m[2].toLowerCase();
    const unsigned = suf.includes('u');
    const longs = suf.includes('ll') ? 2 : suf.includes('l') ? 1 : 0;
    const decimal = !isHex && !(digits.length > 1 && digits[0] === '0');
    // 整数の定数の型（C17 6.4.4.1）：値が入る最初の型
    const cands = [];
    if (longs === 0) cands.push(...(unsigned ? [T.uint] : decimal ? [T.int] : [T.int, T.uint]));
    if (longs <= 1) cands.push(...(unsigned ? [T.ulong] : decimal ? [T.long] : [T.long, T.ulong]));
    cands.push(...(unsigned ? [T.ullong] : decimal ? [T.llong] : [T.llong, T.ullong]));
    const fits = (t) => big <= (t.signed ? (1n << BigInt(t.size * 8 - 1)) - 1n : (1n << BigInt(t.size * 8)) - 1n);
    const ctype = cands.find(fits);
    if (!ctype) throw this.ctx.syntaxError(`整数の定数 ${raw} が大きすぎます`, tk.from, 'integer constant is too large for its type');
    return this.node('Literal', tk.from, tk.to, { value: isWide(ctype) ? big : Number(big), raw, ctype });
  }

  /** string::npos・std::string::npos（size_t の最大の値。ADR-041）。tk は string か std、次の字句は :: */
  npos(tk) {
    this.next();
    const end = this.next();
    return this.node('Literal', tk.from, end.to, { value: 18446744073709551615n, raw: this.ctx.src.slice(tk.from, end.to), ctype: T.ulong });
  }

  /**
   * va_arg(ap, 型)（ADR-031）。引数の数の誤りは、gcc の前処理（マクロの展開）と同じ文面で、閉じかっこの所で知らせる
   */
  vaArg(tk) {
    const callee = this.node('Identifier', tk.from, tk.to, { name: 'va_arg' });
    this.next();   // (
    const args = this.at(')') ? [] : [this.parseExpr(2)];
    if (!this.at(',')) {
      throw this.ctx.syntaxError('va_arg には、va_list の変数と、読む値の型の 2 つを書きます（va_arg(ap, int)）', this.posHere(),
        `macro "va_arg" requires 2 arguments, but only 1 given`);
    }
    this.next();
    const typeAt = this.posHere();
    const vaType = this.parseTypeName();
    if (this.at(',')) {
      let n = 2, depth = 0;
      for (; this.peek() && !(depth === 0 && this.at(')')); this.next()) {
        if (this.at('(')) depth++;
        else if (this.at(')')) depth--;
        else if (depth === 0 && this.at(',')) n++;
      }
      throw this.ctx.syntaxError('va_arg には、va_list の変数と、読む値の型の 2 つを書きます（va_arg(ap, int)）', this.posHere(),
        `macro "va_arg" passed ${n} arguments, but takes just 2`);
    }
    const close = this.expect(')');
    return this.node('CallExpression', tk.from, close.to, { callee, arguments: args, vaType, vaTypeLoc: this.ctx.pm.loc(typeAt) });
  }

  /** 型の名前（キャスト・sizeof の中）：int・unsigned long・struct Node *・int [3]・char ** */
  parseTypeName({ noArray = false } = {}) {
    const words = [];
    const tk0 = this.peek();
    if (this.ctx.lang === 'cpp' && tk0?.t === 'id' && this.ctx.classTemplates.has(tk0.v) && this.peek(1)?.v === '<') {
      this.next();
      let type = this.ctx.converter.instantiateClass(tk0.v, this.typeArgList(), tk0.from);   // Stack<int>（ADR-018）
      while (this.at('*')) { this.next(); type = ptr(type); }
      return type;
    }
    // std::string・std::vector<int>（p<std::string>(s)・vector<std::string> v{…} の型引数。XR-083）：std:: を読み飛ばして、下の名前と同じに読む
    const stdName = this.ctx.lang === 'cpp' && tk0?.v === 'std' && tk0.t === 'id' && this.peek(1)?.v === '::' ? this.peek(2) : null;
    if (stdName?.t === 'id' && (stdName.v === 'string' || ((TEMPLATES.has(stdName.v) || CMP_TEMPLATES.has(stdName.v)) && this.peek(3)?.v === '<'))) {
      this.next(); this.next(); this.next();
      let type = stdName.v === 'string' ? T.string : this.templateArgs(stdName.v);
      while (this.at('*')) { this.next(); type = ptr(type); }
      return type;
    }
    if (this.ctx.lang === 'cpp' && tk0?.t === 'id' && (TEMPLATES.has(tk0.v) || (CMP_TEMPLATES.has(tk0.v) && this.peek(1)?.v === '<') || (tk0.v === 'string' && this.ctx.usingStd))) {
      this.next();
      let type = tk0.v === 'string' ? T.string : this.templateArgs(tk0.v);
      while (this.at('*')) { this.next(); type = ptr(type); }
      return type;
    }
    if (this.stdTypedefAt(0)) {   // std::size_t（ADR-041）
      this.next(); this.next();
      words.push({ t: 'base', type: this.ctx.stdTypedefs.get(this.next().v) });
    }
    while (this.peek()?.t === 'id' && (this.isTypeWord(this.peek().v) || (!words.some(w => w.t === 'base') && this.ctx.isTypeName(this.peek().v)))) {
      const w = this.next();
      if (w.v === 'struct' || w.v === 'enum' || w.v === 'union') {
        const tag = this.peek();
        if (tag?.t !== 'id') throw this.ctx.syntaxError(`${w.v} のあとに名前が必要です`, this.posHere(), `expected identifier before ${tag ? quoteTok(tag) : 'end of input'}`);
        this.next();
        words.push({ t: 'base', type: tagType(this.ctx, w.v, tag.v, w.from) });
      } else if (this.ctx.isTypeName(w.v)) {
        words.push({ t: 'base', type: this.ctx.typedefs.get(w.v) });
      } else {
        words.push({ t: 'word', v: w.v, from: w.from });
      }
    }
    let type = specifierType(this.ctx, words, this.posHere());
    while (this.at('*')) {
      this.next();
      while (this.peek()?.v === 'const' || this.peek()?.v === 'volatile') this.next();
      type = ptr(type);
    }
    // 関数へのポインタ・配列へのポインタの型名（(int (*)(int))p・sizeof(int (*)[3])）：まだ（ADR-010）
    if (this.at('(') && this.peek(1)?.v === '*') {
      throw this.ctx.unsupported('かっこの付いた型名（関数へのポインタの型へのキャスト・sizeof など）', this.posHere(), 'parenthesized type names');
    }
    const dims = [];
    while (!noArray && this.at('[')) {
      this.next();
      const e = this.parseExpr(1);
      this.expect(']');
      dims.push(constInt(this.ctx, e));
    }
    for (let k = dims.length - 1; k >= 0; k--) type = array(type, dims[k]);
    return type;
  }

  /** 初期化子（式、または { … }）。designators：.x = 1・[2] = 5 */
  parseInitializer() {
    if (!this.at('{')) return this.parseExpr(2);
    const open = this.next();
    const elements = [];
    while (!this.at('}')) {
      const start = this.posHere();
      let designator = null;
      if (this.at('.') && this.peek(1)?.t === 'id') {
        this.next();
        designator = { field: this.next().v };
        this.expect('=');
      } else if (this.at('[')) {
        this.next();
        designator = { index: constInt(this.ctx, this.parseExpr(2)) };
        this.expect(']');
        this.expect('=');
      }
      const value = this.parseInitializer();
      elements.push(designator ? { ...value, designator, designatorRange: [start, value.range[0]] } : value);
      if (!this.at(',')) break;
      this.next();
    }
    const close = this.expect('}');
    return this.node('ArrayExpression', open.from, close.to, { elements, initList: true });
  }
}

/** 「型が見つかりません」の説明。size_t・int32_t などは、定めるヘッダーを添える（ADR-041） */
function unknownTypeJa(ctx, name, pos) {
  const lib = THREAD_LATER[name];
  if (lib && ctx.lang === 'cpp' && (ctx.usingStd || name.startsWith('std::')) && lib.some(h => ctx.includes.has(h))) throw ctx.existsButLater(`std::${name.replace(/^std::/, '')}`, pos, `'std::${name.replace(/^std::/, '')}'`);   // ADR-048
  if (!STD_TYPEDEF_NAMES.has(name)) {
    const lib = ctx.libraryName(name, pos);
    if (lib?.error) throw lib.error;
    return `型 ${name} が見つかりません${lib ? `（${name} を使うには、<${lib.header}> を #include します）` : ''}`;
  }
  const h = name === 'size_t' || name === 'ptrdiff_t' ? (ctx.lang === 'cpp' ? '<cstddef>' : '<stddef.h>') : (ctx.lang === 'cpp' ? '<cstdint>' : '<stdint.h>');
  return `型 ${name} が見つかりません（${name} を使うには、${h} を #include します）`;
}

/** struct・enum のタグの型（なければ作る） */
function tagType(ctx, kw, tag, pos) {
  if (kw === 'union') throw ctx.unsupported('共用体（union）', pos, 'unions');
  if (kw === 'enum') return T.int;
  let st = ctx.structs.get(tag);
  if (!st) {
    st = struct(tag);
    // C++：struct Point の Point だけで型の名前になる（型の書き方も Point。ADR-009 の追記 5a）
    if (ctx.lang === 'cpp') {
      st.alias = tag;
      if (!ctx.typedefs.has(tag)) ctx.typedefs.set(tag, st);
    }
    ctx.structs.set(tag, st);
  }
  return st;
}

/** 型の指定の語（unsigned・long・int・const・typedef の名前・構造体）→ 型 */
function specifierType(ctx, words, pos) {
  // C11 の _Atomic int（ADR-048 段階 3 ★13）：atomic_int と同じ。整数と bool だけ
  if (ctx.lang === 'c' && words.some(w => w.t === 'word' && w.v === '_Atomic')) {
    const t = specifierType(ctx, words.filter(w => !(w.t === 'word' && w.v === '_Atomic')), pos);
    if (!isInteger(t) && t !== T.bool) throw ctx.unsupported(`_Atomic ${typeName(t)}（_Atomic は整数と bool に使えます）`, pos, `_Atomic ${typeName(t)}`);
    return atomicType(t);
  }
  const base = words.find(w => w.t === 'base');
  const kws = words.filter(w => w.t === 'word' && w.v !== 'const' && w.v !== 'volatile').map(w => w.v);
  if (base) {
    if (kws.length) throw ctx.syntaxError(`型の指定が正しくありません（${kws.join(' ')}）`, pos, `two or more data types in declaration specifiers`);
    return base.type;
  }
  if (!kws.length) throw ctx.syntaxError('型の名前がありません', pos, 'expected specifier-qualifier-list');
  const count = (w) => kws.filter(k => k === w).length;
  const unsigned = count('unsigned'), signed = count('signed'), longs = count('long'), shorts = count('short');
  const others = kws.filter(k => !['unsigned', 'signed', 'long', 'short', 'int'].includes(k));
  // gcc と同じ文面（組み合わせごとに違う）
  const bad = (en) => ctx.syntaxError(`型の指定が正しくありません（${kws.join(' ')}）`, pos, en);
  if (unsigned && signed) throw bad("both 'signed' and 'unsigned' in declaration specifiers");
  if (unsigned > 1 || signed > 1) throw bad(`duplicate '${unsigned > 1 ? 'unsigned' : 'signed'}'`);
  if (longs > 2) throw bad("'long long long' is too long for GCC");
  if (shorts > 1) throw bad("duplicate 'short'");
  if (longs && shorts) throw bad(`both '${longs === 2 ? 'long long' : 'long'}' and 'short' in declaration specifiers`);
  if (others.length > 1 || count('int') > 1) throw bad('two or more data types in declaration specifiers');
  const other = others[0];
  if (other) {
    const modWord = ['unsigned', 'signed', 'short', 'long'].find(m => count(m));
    const mod = modWord === 'long' && longs === 2 ? 'long long' : modWord;
    const okWith = { char: ['unsigned', 'signed'], double: ['long'] }[other] ?? [];
    if (mod && !okWith.includes(mod) && !(other === 'double' && mod === 'long')) {
      throw ctx.syntaxError(`${mod} と ${other} はいっしょに使えません`, pos, `both '${mod}' and '${other}' in declaration specifiers`);
    }
    if (other === 'char' && !longs && !shorts && !count('int')) return unsigned ? T.uchar : signed ? T.schar : T.char;
    if (other === 'double' && !unsigned && !signed && !shorts && !count('int')) {
      if (longs) throw ctx.unsupported('long double', pos, 'long double');
      return T.double;
    }
    if (!unsigned && !signed && !longs && !shorts && !count('int')) {
      if (other === 'float') return T.float;
      if (other === 'void') return T.void;
      if (other === '_Bool' || other === 'bool') return T.bool;
    }
    throw ctx.syntaxError(`型の指定が正しくありません（${kws.join(' ')}）`, pos, 'two or more data types in declaration specifiers');
  }
  if (shorts) return unsigned ? T.ushort : T.short;
  if (longs === 2) return unsigned ? T.ullong : T.llong;
  if (longs === 1) return unsigned ? T.ulong : T.long;
  return unsigned ? T.uint : T.int;
}

/** メンバー関数の g++ の書き方（no declaration matches 'void Counter::add(int)'） */
function gccTypeNameOf(m) {
  return `${m.isCtor || m.isDtor ? '' : `${typeName(m.returnType)} `}${m.owner.tag}::${m.methodName}(${m.params.map(p => typeName(p.ctype)).join(', ')})`;
}

/** 定数の整数の式（配列の長さ・case のラベル・列挙の値）を計算する */
export function constInt(ctx, e) {
  const v = constValue(ctx, e);
  if (v === null) throw ctx.syntaxError('ここには定数（数・#define の名前など）が必要です', e.range[0], 'expression must be an integer constant');
  return Number(v);
}

function constValue(ctx, e) {
  const bin = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : null), '%': (a, b) => (b ? a % b : null),
    '<<': (a, b) => a << b, '>>': (a, b) => a >> b, '&': (a, b) => a & b, '|': (a, b) => a | b, '^': (a, b) => a ^ b,
    '<': (a, b) => BigInt(a < b), '>': (a, b) => BigInt(a > b), '<=': (a, b) => BigInt(a <= b), '>=': (a, b) => BigInt(a >= b),
    '==': (a, b) => BigInt(a === b), '!=': (a, b) => BigInt(a !== b), '&&': (a, b) => BigInt(!!a && !!b), '||': (a, b) => BigInt(!!a || !!b) };
  switch (e.type) {
    case 'Literal': return isInteger(e.ctype) ? BigInt(e.value instanceof CChar ? e.value.code : e.value) : null;
    case 'Identifier': {
      if (ctx.enumConsts.has(e.name)) return BigInt(ctx.enumConsts.get(e.name));
      const k = ctx.constInts.get(e.name);
      if (!k) return null;
      k.decl.constUsed = true;   // int a[N]; だけに使った N も「使われていません」の注意を出さない（notices.js）
      return k.value;
    }
    case 'SizeofExpression': {
      const t = e.argType ?? staticTypeOf(e.argument);
      return t ? BigInt(t.size) : null;
    }
    case 'UnaryExpression': {
      const a = constValue(ctx, e.argument);
      if (a === null) return null;
      return { '-': -a, '+': a, '~': ~a, '!': BigInt(!a) }[e.operator] ?? null;
    }
    case 'BinaryExpression': case 'LogicalExpression': {
      const a = constValue(ctx, e.left), b = constValue(ctx, e.right);
      if (a === null || b === null) return null;
      return bin[e.operator](a, b);
    }
    case 'ConditionalExpression': {
      const t = constValue(ctx, e.test);
      return t === null ? null : constValue(ctx, t ? e.consequent : e.alternate);
    }
    case 'CastExpression': return isInteger(e.targetType) ? constValue(ctx, e.argument) : null;
  }
  return null;
}

/** sizeof の中の式の型（定数の式で分かる範囲：文字列リテラル） */
function staticTypeOf(e) {
  return e.type === 'Literal' ? e.ctype : null;
}

// ── 文・宣言 ───────────────────────────────────────────────────────────────────

const kids = (n) => {
  const out = [];
  for (let c = n.firstChild; c; c = c.nextSibling) if (!/Comment$/.test(c.name)) out.push(c);
  return out;
};
const text = (ctx, n) => ctx.src.slice(n.from, n.to);

/** 構文エラーのノード（⚠）から説明を選ぶ（Phase 0：よくある誤りだけ。Phase 2 で gcc の文面に合わせて広げる） */
function explainSyntaxError(ctx, errNode) {
  const src = ctx.src;
  // 誤りの直前の、空白でない文字
  let p = errNode.from - 1;
  while (p >= 0 && /\s/.test(src[p])) p--;
  const prev = src[p];
  const nextTok = (() => { try { return tokenize(src, errNode.from).find(Boolean); } catch { return null; } })();
  const before = nextTok ? `before ${quoteTok(nextTok)}` : 'at end of input';
  // 行の終わりで止まっている文：「;」の忘れ（gcc は次の字句の行で知らせる）
  if (prev && !/[;{}]/.test(prev) && nextTok && src.slice(p + 1, nextTok.from).includes('\n')) {
    return ctx.syntaxError('文の終わりに「;」がありません', p, `expected ';' ${before}`);
  }
  // 値で終わった直後に、値が始まる（printf("a") "b";）：「;」の忘れ
  const prevTok = (() => { try { return tokenize(src, 0, errNode.from).at(-1); } catch { return null; } })();
  const endsValue = (t) => t && (['id', 'num', 'str', 'chr'].includes(t.t) || t.v === ')' || t.v === ']');
  const startsValue = (t) => t && (['id', 'num', 'str', 'chr'].includes(t.t) || t.v === '(');
  if (endsValue(prevTok) && startsValue(nextTok)) {
    return ctx.syntaxError(`「${nextTok.v}」の前に演算子か「;」が必要です`, prevTok.to - 1, `expected ';' ${before}`);
  }
  if (errNode.from >= src.length || !nextTok) {
    return ctx.syntaxError('「}」が足りません', Math.max(0, src.length - 1), "expected declaration or statement at end of input");
  }
  return ctx.syntaxError(`ここで文法の誤りがあります（「${nextTok.v}」の前後）`, nextTok.from, `expected expression ${before}`);
}

/**
 * `@lezer/cpp` が誤りとした所を含む文を、自前の解析器で読み直す。
 * - 式の文として読めれば、その文を `_` と空白（改行は残す）に置き換えたソースを返す（{ src }）。意味の誤りは静的な検査が見つける
 * - 自前の解析器が誤りを見つけたら、その説明を返す（{ error }。gcc と同じ文面にしてある）
 * - どちらでもなければ null（誤りのノードの位置から説明を選ぶ）
 */
function diagnoseStatement(ctx, src, errNode) {
  // vector<int> v{1, 2, 3} cout << …;（{ } で初期化する宣言の ; の書き忘れ。台帳 XR-070）：g++ は次の字句の所で知らせる
  if (errNode.parent?.name === 'Declaration' && errNode.from === errNode.to && errNode.prevSibling?.name === 'InitDeclarator' && ctx.src[errNode.prevSibling.to - 1] === '}') {
    const nextTok = (() => { try { return tokenize(ctx.src, errNode.prevSibling.to).find(Boolean); } catch { return null; } })();
    if (nextTok) return { error: ctx.syntaxError(`「${nextTok.v}」の前に「;」が必要です（その前の宣言の終わり）`, nextTok.from, `expected ',' or ';' before ${quoteTok(nextTok)}`) };
  }
  // ラベルのすぐ後が宣言か }（again: int y = 1;・done: }。gcc は通す。ADR-049）：lezer はラベルの本体を誤りと読む。
  // ラベルの : を ; に変えて読み直す（ラベルだけの式の文になる。Converter がラベルの印に戻す）
  for (let a = errNode; a && a.name !== 'CompoundStatement'; a = a.parent) {
    if (a.name !== 'LabeledStatement') continue;
    const id = a.getChild('StatementIdentifier');
    const colon = id ? src.indexOf(':', id.to) : -1;
    if (colon < 0 || (ctx.labelMasks ??= new Set()).has(colon)) break;
    ctx.labelMasks.add(colon);
    return { src: src.slice(0, colon) + ';' + src.slice(colon + 1) };
  }
  // 誤りを含む文。先にブロック・制御文に当たったら、文の中の誤りではない（for (…; i++ { など。以前はここで
  // 関数の定義まで上がり、関数の先頭の正しい宣言を読み直して誤りとしていた）
  let st = errNode;
  // printf(c, s[0], s[0], …);（添字の引数が多い呼び出し。台帳 XR-070）：@lezer/cpp は、関数の中の関数の定義（名前 printf、引数 c, s[0], …、
  // 本体は ; から後ろ）と読むことがある。誤りはその「本体」の先頭。呼び出しの文として読み直す
  let nestedCall = null;
  if (errNode.parent?.name === 'CompoundStatement' && errNode.parent.parent?.name === 'FunctionDefinition' && errNode.from === errNode.parent.from
    && errNode.parent.parent.parent?.name === 'CompoundStatement' && kids(errNode.parent.parent)[0]?.name === 'FunctionDeclarator') {
    st = nestedCall = errNode.parent.parent;
  }
  // （int int x; は @lezer/cpp が関数の定義と読むので、FunctionDefinition も文に数える）
  while (st && !['ExpressionStatement', 'Declaration', 'FunctionDefinition', 'ReturnStatement'].includes(st.name)) {
    if (['CompoundStatement', 'ForStatement', 'IfStatement', 'WhileStatement', 'DoStatement', 'SwitchStatement', 'CaseStatement', 'ConditionClause'].includes(st.name)) return null;
    st = st.parent;
  }
  if (!st) return null;
  let toks;
  try { toks = tokenize(ctx.src, st.from); } catch { return null; }
  // 文の終わり：最初の ;（かっこが閉じていなくても。gcc もそこで知らせる）
  const semi = toks.find(tk => tk.v === ';' && tk.t === 'op');
  if (!semi || semi.from <= st.from) return null;
  const end = semi.from;
  const body = ctx.tokens(st.from, end);
  try {
    if (body[0]?.t === 'id' && TYPE_WORDS.has(body[0].v)) {
      // 宣言：型の語・初期化子を読む
      const words = [];
      let i = 0;
      while (body[i]?.t === 'id' && TYPE_WORDS.has(body[i].v)) words.push({ t: 'word', v: body[i].v, from: body[i++].from });
      specifierType(ctx, words, body[0].from);
      // 変数ごと（, で区切る。かっこ・{ } の中の , は区切りではない）に、初期化子を読む
      const pieces = [[]];
      let depth = 0;
      for (const tk of body.slice(i)) {
        if (tk.t === 'op' && '([{'.includes(tk.v)) depth++;
        if (tk.t === 'op' && ')]}'.includes(tk.v)) depth--;
        if (depth === 0 && tk.t === 'op' && tk.v === ',') { pieces.push([]); pieces.at(-2).endTok = tk; continue; }
        pieces.at(-1).push(tk);
      }
      for (const piece of pieces) {
        const eq = piece.findIndex(t => t.v === '=' && t.t === 'op');
        if (eq < 0) continue;
        const endTok = piece.endTok ?? semi;
        const p = new ExprParser(ctx, piece.slice(eq + 1), endTok.from, endTok);
        p.parseInitializer();
        if (p.peek()) throw ctx.syntaxError(`「${p.peek().v}」の前に「;」が必要です`, p.peek().from, `expected ',' or ';' before ${quoteTok(p.peek())}`);
      }
      return null;
    }
    if (st.name === 'ReturnStatement') {
      if (body.length > 1) new ExprParser(ctx, body.slice(1), end, semi).parseAll();
      return null;
    }
    new ExprParser(ctx, body, end, semi).parseAll();
  } catch (e) {
    if (e instanceof CSyntaxError) return { error: e };
    throw e;
  }
  if (st.name !== 'ExpressionStatement' && st !== nestedCall) return null;
  const blank = '_' + ctx.src.slice(st.from + 1, end).replace(/[^\n]/g, ' ');
  return { src: src.slice(0, st.from) + blank + src.slice(end) };
}

/**
 * int a[3]{4, 5, 6};：@lezer/cpp は配列の名前の関数の定義と読み、{ } の中の 4, 5, 6 を誤りとする。
 * 誤りがその { } の中なら数えない（文として読み直す。Parser の FunctionDefinition）
 */
function inArrayBraceInit(node) {
  for (let n = node.parent; n; n = n.parent) if (n.name === 'FunctionDefinition') return isArrayBraceDef(n);
  return false;
}

/** @lezer/cpp が関数の定義と読んだ int a[3]{4, 5, 6} か（名前が配列で、かっこの引数がない） */
function isArrayBraceDef(n) {
  return !!n.getChild('ArrayDeclarator') && !!n.getChild('CompoundStatement') && !n.getChild('FunctionDeclarator');
}

/**
 * m[{1, 2}]（map の pair・構造体のキー。ADR-044）の { } を、同じ長さの ( ) に見せかける。@lezer/cpp は [ ] の中の { } を
 * ブロックと読んで文を誤りとする。木からは位置だけを使い、式は元のソースから読み直す（ADR-001）ので、意味は変わらない
 */
export function maskSubscriptBraces(src) {
  if (!src.includes('[')) return src;
  const out = src.split('');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") { for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if (c !== '[') continue;
    let j = i + 1;
    while (/\s/.test(src[j] ?? '')) j++;
    if (src[j] !== '{') continue;
    // 対応する } と、その次の ]（文字列の中の { } は数えない）
    let depth = 0, k = j, braces = [];
    for (; k < src.length; k++) {
      const d = src[k];
      if (d === '"' || d === "'") { for (k++; k < src.length && src[k] !== d; k++) if (src[k] === '\\') k++; continue; }
      if (d === '{') { depth++; braces.push(k); } else if (d === '}') { braces.push(k); if (--depth === 0) break; } else if (d === ';') break;
    }
    if (depth !== 0) continue;
    let m = k + 1;
    while (/\s/.test(src[m] ?? '')) m++;
    if (src[m] !== ']') continue;
    for (const b of braces) out[b] = src[b] === '{' ? '(' : ')';
    i = k;
  }
  return out.join('');
}

const STDBOOL_INCLUDE = /^[ \t]*#[ \t]*include[ \t]*<stdbool\.h>/m;
const BOOL_WORDS = new Set(['bool', 'true', 'false']);

/** 名前のすぐ後の { が、変数の初期化ではないもの（struct P {・else {・int f() const { など） */
const NOT_BRACE_INIT_NAMES = new Set(['struct', 'class', 'enum', 'union', 'namespace', 'else', 'do', 'try', 'const', 'override', 'final', 'noexcept', 'mutable', 'return', 'new', 'throw']);
const NOT_BRACE_INIT_BEFORE = new Set(['struct', 'class', 'enum', 'union', 'namespace', 'public', 'private', 'protected', 'virtual', 'typename', 'return', 'new', 'throw', 'case', 'goto']);

/**
 * vector<int> v{1, 2, 3};・P p{1, 2, 3};（要素が 3 つ以上の { } で初期化する宣言。台帳 XR-070）の { } の中身を、同じ長さの
 * 1 つの名前（_____）に見せかける。@lezer/cpp は、この形を名前 v の関数の定義と読んで、中身を誤りとする（クラスのメンバーでは
 * 後ろの宣言まで巻き込む）。木からは位置だけを使い、初期化子は元のソースから読み直す（ADR-001）ので、意味は変わらない。
 * @lezer/cpp が誤りを見つけたときにだけ使う（正しく読めているプログラムの木は変えない）
 */
export function maskBraceInits(src) {
  let toks;
  try { toks = tokenize(src); } catch { return src; }
  const out = src.split('');
  let changed = false;
  for (let i = 1; i + 1 < toks.length; i++) {
    const id = toks[i], open = toks[i + 1], before = toks[i - 1];
    if (id.t !== 'id' || open.v !== '{' || open.t !== 'op' || NOT_BRACE_INIT_NAMES.has(id.v)) continue;
    // 型のあとの名前（P p{・vector<int> v{・int *q{・…, w{）
    if (!(before.t === 'id' ? !NOT_BRACE_INIT_BEFORE.has(before.v) : ['>', '>>', '*', '&', ','].includes(before.v) && before.t === 'op')) continue;
    let depth = 0, k = i + 1, commas = 0, plain = true;
    for (; k < toks.length; k++) {
      const v = toks[k].t === 'op' ? toks[k].v : '';
      if (v === '{' || v === '(' || v === '[') depth++;
      else if (v === '}' || v === ')' || v === ']') { if (--depth === 0) break; }
      else if (v === ';') plain = false;
      else if (v === ',' && depth === 1) commas++;
      // ラムダ式（[…](…) { … }）のある { } は伏せない（本体の位置を木から引くので）
      if (v === ']' && ['(', '{'].includes(toks[k + 1]?.v)) plain = false;
    }
    const after = toks[k + 1];
    // 宣言の終わり（; か ,）。; を書き忘れて次の文の名前が続くもの（v{1, 2, 3} cout << …）も、宣言として読ませて誤りを説明する
    if (k >= toks.length || !plain || !commas || !after || !(after.t === 'id' || after.t === 'op' && (after.v === ';' || after.v === ','))) continue;
    for (let j = open.to; j < toks[k].from; j++) out[j] = '_';
    changed = true;
    i = k;
  }
  return changed ? out.join('') : src;
}

/**
 * unsigned(3)・long(x)（型の語 1 つの、関数の形の型変換。台帳 XR-070）の型の語を、同じ長さの名前（________）に見せかける。
 * @lezer/cpp は int( ) は読めるが、unsigned( )・long( )・short( )・signed( ) を初期値や引数の中で誤りとする。
 * 文の先頭のもの（unsigned (*fp)(int); の宣言）と、( のあとが *・& のものは変えない。maskBraceInits と同じく、誤りを見つけたときにだけ使う
 */
export function maskSizedCasts(src) {
  let toks;
  try { toks = tokenize(src); } catch { return src; }
  const out = src.split('');
  let changed = false;
  for (let i = 1; i + 2 < toks.length; i++) {
    const tk = toks[i], before = toks[i - 1];
    if (tk.t !== 'id' || !['unsigned', 'signed', 'long', 'short'].includes(tk.v) || toks[i + 1].v !== '(' || toks[i + 1].t !== 'op') continue;
    if (['*', '&'].includes(toks[i + 2].v) || before.t === 'id' && before.v !== 'return' || before.t === 'op' && [';', '{', '}'].includes(before.v)) continue;
    for (let j = tk.from; j < tk.to; j++) out[j] = '_';
    changed = true;
  }
  return changed ? out.join('') : src;
}

/**
 * const char *const *n（* と * の間の const。XR-083）の const を空白に見せかける。@lezer/cpp は引数の * const * の後の名前を誤りとする。
 * 間のポインタが const であること（書き換えられないこと）は見なくなるが、正しいプログラムの動きは変わらない。誤りを見つけたときにだけ使う
 */
export function maskMiddlePointerConst(src) {
  let toks;
  try { toks = tokenize(src); } catch { return src; }
  const out = src.split('');
  let changed = false;
  for (let i = 1; i + 1 < toks.length; i++) {
    const tk = toks[i];
    if (tk.t !== 'id' || tk.v !== 'const' || toks[i - 1].v !== '*' || toks[i - 1].t !== 'op' || toks[i + 1].v !== '*' || toks[i + 1].t !== 'op') continue;
    for (let j = tk.from; j < tk.to; j++) out[j] = ' ';
    changed = true;
  }
  return changed ? out.join('') : src;
}

/**
 * va_arg(ap, char *) の型を、同じ長さの名前（______）に見せかける（ADR-031）。@lezer/cpp は呼び出しの引数に型を読めず、
 * int x = va_arg(ap, int); の宣言を誤りとする。木からは位置だけを使い、式は元のソースから読み直す（ADR-001）ので、意味は変わらない
 */
function maskVaArgTypes(src) {
  if (!STDARG_INCLUDE.test(src)) return src;
  return src.replace(/\bva_arg(\s*\((?:[^(),]|\([^()]*\))*,)([^(),;]*)\)/g,
    (m, head, type) => `va_arg${head}${type.replace(/\S(?:.*\S)?/, (t) => '_'.repeat(t.length))})`);
}

/**
 * C のソースを読み、AST を返す。
 * @param {string} source
 * @param {{lang?: 'c'|'cpp'}} [opts]
 * @throws {CSyntaxError}
 */
export function parse(source, { lang = 'c' } = {}) {
  try { return parseSource(source, lang); } catch (e) {
    if (!(e instanceof CSyntaxError) || e.unsupported) throw e;
    const lineOf = (() => { const pm = positionMapper(source); return (pos) => pm.loc(pos); })();
    throw unknownHeaderBefore(source, lang, e, lineOf) ?? conditionalBefore(source, lang, e, lineOf) ?? laterSyntaxError(source, lang, e, lineOf) ?? macroStatementError(source, lang, e) ?? e;
  }
}

/**
 * 構文エラーの行までに、まだ使えない条件つきの前処理（#if・#ifdef・#ifndef・#else・#elif・#endif）があれば、それを先に知らせる（XR-085）。
 * このツールは、使わない側（#ifdef _MSC_VER の中）も読み、初期化子の並びの中の #if を式の途中と読むので、書いた人の誤りではない構文エラーになる
 */
function conditionalBefore(source, lang, error, lineOf) {
  for (const m of source.matchAll(/^[ \t]*(#[ \t]*(if|ifdef|ifndef|else|elif|endif))\b/gm)) {
    const at = m.index + m[0].indexOf('#');
    if (lineOf(at).line > error.line) return null;
    return new Ctx(source, positionMapper(source), lang).unsupported(`前処理の指令（#${m[2]}）`, at, `the preprocessing directive #${m[2]}`);
  }
  return null;
}

/** 構文エラーの行より前に、まだ使えないヘッダーの #include があれば、それを先に知らせる（使う側の構文エラーは、ヘッダーの型を知らないため。ADR-053） */
function unknownHeaderBefore(source, lang, error, lineOf) {
  const conv = new Converter(new Ctx(source, positionMapper(source), lang));
  for (const m of source.matchAll(/^[ \t]*#[ \t]*include[ \t]*<([^>\n]+)>/gm)) {
    if (lineOf(m.index).line >= error.line) return null;
    if (lang === 'cpp' ? !(m[1] in CPP_HEADERS) : !KNOWN_HEADERS.has(m[1])) return conv.unknownHeader(m[1], m.index);
  }
  return null;
}

/** ソースを、前処理の行（#define … など）と、そのほかの部分に分ける：[{ directive, from, to }] */
function splitDirectives(source) {
  const parts = [];
  let last = 0;
  // 行の頭の # から行の終わりまで（行の終わりの \ で続く行も）
  for (const m of source.matchAll(/^[ \t]*#(?:[^\\\n]|\\[^])*/gm)) {
    parts.push({ directive: false, from: last, to: m.index }, { directive: true, from: m.index, to: m.index + m[0].length });
    last = m.index + m[0].length;
  }
  parts.push({ directive: false, from: last, to: source.length });
  return parts;
}

/**
 * 構文エラーの原因が、文・宣言・型に展開するマクロ（#define LOOP(i, n) for (…)・#define INT int）か（ADR-053）。
 * このツールは、マクロを式の中でだけ展開する。すべて展開したソースなら読めるとき（または、別の未対応で止まるとき）は、
 * それだけを展開しないと読めないマクロを探し、書いた人の誤りではなく未対応だと知らせる。展開しても読めなければ null か undefined（元の説明のまま）
 */
function macroStatementError(source, lang, error) {
  const parts = splitDirectives(source);
  const used = new Map();   // 使った順：名前 → 使った位置の並び
  const expanded = (skip) => {
    const ctx = new Ctx(source, positionMapper(source), lang);
    let out = '';
    for (const p of parts) {
      const src = source.slice(p.from, p.to);
      const m = p.directive && src.match(/^\s*#\s*define\s+([A-Za-z_]\w*)(\(([^)]*)\))?([^]*)$/);
      if (m) {
        if (m[1] === skip) out += src;
        else out += '\n'.repeat(src.split('\n').length - 1);
        if (m[1] !== skip) ctx.defineMacro(m[1], m[2] ? m[3].split(',').map(s => s.trim()).filter(Boolean) : null, m[4].replace(/\\\n/g, ' '), p.from);
        continue;
      }
      if (p.directive) { out += src; continue; }
      const toks = tokenize(source, p.from, p.to);
      for (const t of toks) if (t.t === 'id' && ctx.macros.has(t.v)) used.set(t.v, [...(used.get(t.v) ?? []), t.from]);
      // 行を元のソースに合わせる（同じ誤りかを行でも比べる）
      let at = p.from;
      for (const t of ctx.expand(toks, new Set())) {
        out += ` ${'\n'.repeat(Math.max(0, source.slice(at, t.from).split('\n').length - 1))}${t.v}`;
        at = Math.max(at, t.from);
      }
      out += '\n'.repeat(source.slice(at, p.to).split('\n').length - 1);
    }
    return out;
  };
  let last = null;
  const reads = (skip) => {
    try { parseSource(expanded(skip), lang); return true; } catch (e) { last = e; return !!e.unsupported; }
  };
  if (!parts.some(p => p.directive && /^\s*#\s*define\b/.test(source.slice(p.from, p.to)))) return null;
  const lineOf = (pos) => positionMapper(source).loc(pos).line;
  const later = (name, pos) => new CUnsupportedError(`マクロ ${name} を文・宣言・型に展開する使い方（式に展開するマクロは使えます）`, positionMapper(source).loc(pos),
    `the macro '${name}', which expands to statements, declarations or types,`);
  if (!reads(null)) {
    // 展開しても読めない：同じ誤りなら、マクロのせいではない。違う誤りなら、元の誤りはマクロのせいなので、その行のマクロを知らせる
    const same = (a, b) => a?.line === b.line && a?.gcc?.replace(/ before .*/, '') === b.gcc?.replace(/ before .*/, '');   // before 'LOOP' と before 'for' は同じ
    if (same(last, error)) return null;
    for (const [name, at] of used) for (const pos of at) if (lineOf(pos) === error.line && !reads(name) && same(last, error)) return later(name, pos);
  } else {
    for (const [name, at] of used) if (!reads(name)) return later(name, at.find(pos => lineOf(pos) >= error.line) ?? at[0]);
  }
}

/**
 * TRUE・FALSE（大文字）を、同じ長さの名前（____）に見せかける（XR-083）。@lezer/cpp は TRUE・FALSE を true・false と同じ字句として読むので、
 * #define TRUE 1 の行を誤りとする。C・C++ では普通の名前（マクロや enum の名前に使う）。#define の行の名前と、そのほかの所の名前を置き換える
 */
function maskTrueFalse(src) {
  if (!/\b(TRUE|FALSE)\b/.test(src)) return src;
  let toks;
  try { toks = tokenize(src); } catch { return src; }
  const out = src.split('');
  const hide = (from, to) => { for (let j = from; j < to; j++) out[j] = '_'; };
  for (const tk of toks) if (tk.t === 'id' && (tk.v === 'TRUE' || tk.v === 'FALSE')) hide(tk.from, tk.to);
  for (const m of src.matchAll(/^([ \t]*#[ \t]*(?:define|undef|ifdef|ifndef)[ \t]+)(TRUE|FALSE)\b/gm)) hide(m.index + m[1].length, m.index + m[0].length);
  return out.join('');
}

function parseSource(source, lang) {
  // C の bool・true・false は、<stdbool.h> を読み込まなければ普通の名前（typedef int bool;・enum { false, true }。台帳 XR-070）
  const masked = maskTrueFalse(maskVaArgTypes(lang === 'c' ? maskCppKeywords(source, STDBOOL_INCLUDE.test(source) ? null : BOOL_WORDS) : maskSubscriptBraces(source)));
  const cppTree = cppParser.parse(masked);
  const pm = positionMapper(source);
  const ctx = new Ctx(source, pm, lang);
  // <stdarg.h>（ADR-031）：lezer は va_arg(ap, int) の型を誤りと読むので、文を読み直す前（下の diagnoseStatement）に va_list と va_arg を知らせる
  if (STDARG_INCLUDE.test(source)) ctx.include('stdarg.h');

  // 字句の誤り（閉じていない文字列など）を先に見る（`@lezer/cpp` はその先を誤って読むので）
  try { tokenize(source); } catch (e) {
    if (e instanceof LexError) throw e.later ? ctx.unsupported(e.later.ja, e.pos, e.later.en) : ctx.syntaxError(e.message, e.pos, e.english);
    throw e;
  }
  // `@lezer/cpp` が誤りとした所が、式の文として C で正しく読めるなら（x + 1 = 5; は構文としては正しい）、
  // その文を中身のない文に見せかけて読み直す。式は元のソースから読み直すので、意味の誤りは静的な検査が見つける
  let lezerSrc = masked;
  let tree = cppTree;
  // vector<std::string> v {"a", "b"};・vector<vector<double>> c{ {1.0}, {2.0} };（XR-083）：@lezer/cpp は誤りとせずに、比較の式
  // （vector < string > v{…}）と読む。型 名前{…} を伏せて、宣言として読み直す
  if (lang === 'cpp') {
    let compared = false;
    tree.iterate({ enter: (n) => { if (n.name === 'CompoundLiteralExpression' && n.node.parent?.name === 'BinaryExpression' && n.node.prevSibling?.name === 'CompareOp') compared = true; } });
    const braced = compared ? maskBraceInits(lezerSrc) : lezerSrc;
    if (braced !== lezerSrc) { lezerSrc = braced; tree = cppParser.parse(lezerSrc); }
  }
  for (let iter = 0; iter < 50; iter++) {
    let firstErr = null;
    tree.iterate({ enter: (n) => { if (!firstErr && n.type.isError && !(lang === 'cpp' && inArrayBraceInit(n.node))) firstErr = n.node; } });
    if (!firstErr) break;
    // まず、文の形を先頭から gcc と同じ順で読む（for (…; i++ { など。structure.js）。形が正しければ、誤りの文を読み直す
    if (iter === 0 && lang === 'c') {
      const se = structureError(source, pm);
      if (se) throw se;
    }
    // 型 名前{a, b, c};・unsigned(3)（台帳 XR-070）：@lezer/cpp が読めない形を見せかけて読み直す
    if (iter === 0) {
      const consts = maskMiddlePointerConst(lezerSrc);
      const braced = lang === 'cpp' ? maskSizedCasts(maskBraceInits(consts)) : consts;
      if (braced !== lezerSrc) { lezerSrc = braced; tree = cppParser.parse(lezerSrc); continue; }
    }
    const d = diagnoseStatement(ctx, lezerSrc, firstErr);
    if (d?.error) throw d.error;
    if (!d) throw explainSyntaxError(ctx, firstErr);
    lezerSrc = d.src;
    tree = cppParser.parse(lezerSrc);
  }

  if (lang === 'cpp') cppUnsupported(ctx, tree);
  const conv = new Converter(ctx);
  // ラムダ式（Phase 6b）：本体は文なので、式の解析器（ExprParser）は読めない。式の中の [ の位置から、木の節を引いて変換する
  ctx.lambdas = new Map();
  ctx.lambdaVars = new Map();   // auto で宣言したラムダ式の変数の名前 → ラムダ式の節（decltype(cmp)。ADR-037）
  ctx.nestedSpecs = new Map();   // クラスの中のクラスの struct { … } の位置 → 型（ADR-039）
  ctx.memberTypes = new Map();   // クラスの中の型の別名 R::iterator → 型（ADR-039）
  ctx.converter = conv;
  if (lang === 'cpp') tree.iterate({ enter: (n) => { if (n.name === 'LambdaExpression') ctx.lambdas.set(n.from, n.node); } });
  const body = [];
  for (const n of kids(tree.topNode)) body.push(...conv.top(n));
  body.push(...conv.takeMethods());   // 関数の本体の中で実体を作ったクラステンプレートのメンバー関数（ADR-018）
  return {
    type: 'Program', body, loc: { line: 1, column: 1 }, end: null, range: [0, source.length], source,
    includes: [...ctx.includes], posixFeatures: !!ctx.posixFeatures, assertOff: !!ctx.assertOff, structs: ctx.structs, enumConsts: ctx.enumConsts, lang, usingStd: ctx.usingStd,
  };
}

/** 多重定義できる演算子（Phase 7c・8。ADR-012）。() は関数オブジェクト（gdb の道具がラムダ式と見分けられない）、型変換はまだ */
export const OVERLOADABLE = new Set(['operator+', 'operator-', 'operator*', 'operator/', 'operator%', 'operator==', 'operator!=', 'operator<', 'operator>',
  'operator<=', 'operator>=', 'operator+=', 'operator-=', 'operator*=', 'operator/=', 'operator<<', 'operator!',
  'operator[]', 'operator=', 'operator++', 'operator--', 'operator()', 'operator->']);   // [] = ++ --：参照を返す関数（Phase 8）。()：関数オブジェクト（ADR-014）。->：自分で書いたイテレーター（ADR-039）

/**
 * 配置のうえで C の構造体と同じ単純なクラスか（g++ の「レイアウトのための POD」）：基底クラス・仮想関数・コンストラクタ・
 * デストラクタを持たず、フィールドがすべて public で、フィールドのクラスも単純なもの。そうでないクラスを基底にすると、
 * 派生クラスのフィールドは基底クラスの後ろの詰め物の所から置かれる（Phase 7）
 */
function isPodLayout(st) {
  const cls = st.cls;
  if (!cls) return true;
  if (st.base || st.polymorphic) return false;
  const special = (n) => n === st.tag || n === `~${st.tag}`;
  if (cls.methods.some(m => special(m.methodName)) || cls.protos.some(p => special(p.name))) return false;
  if (st.fields.some(f => f.defaultInit)) return false;   // メンバーの初期値があれば、コンストラクタを書いたのと同じ
  return st.fields.every(f => (cls.access.get(f.name) ?? 'public') === 'public' && (!isStructType(f.type) || isPodLayout(f.type)));
}
const isStructType = (t) => t?.kind === 'struct';

/**
 * C++ のまだ対応していない書き方（ADR-009 の追記 5d）。`@lezer/cpp` は正しく読むが、変換の途中で別の構文エラーに見えてしまう
 * もの（template <…> を「ここに書けません」とするなど）や、黙って読み飛ばしてしまうもの（継承の : public A）を、
 * 変換の前に、ソースの先頭のものから「まだ対応していません」で止める
 */
const SYSTEM_HEADERS = /^(bits\/stdc\+\+\.h|sys\/\w+\.h|(fcntl|dirent|strings|termios|semaphore|sched|malloc|getopt|dlfcn|poll|pwd|ncurses|curses)\.h)$/;
const CPP_UNSUPPORTED = {
  friend: ['friend', 'friend declarations'],
  NamespaceDefinition: ['名前空間の定義（namespace）', 'namespace definitions'],
};
function cppUnsupported(ctx, tree) {
  let found = null;
  tree.iterate({
    enter: (n) => {
      if (found) return false;
      // if (auto n = f(); n > 0)・while (int x = f())（条件の中の宣言。ADR-053）
      if (n.name === 'ConditionClause' && kids(n.node).some(k => k.name === 'Declaration' || k.name === 'InitStatement')) {
        found = ctx.unsupported('if・switch・while の ( ) の中の宣言（前の行で宣言します）', n.from, 'declarations inside conditions');
        return false;
      }
      const u = CPP_UNSUPPORTED[n.name];
      if (u) { found = ctx.unsupported(u[0], n.from, u[1]); return false; }
    },
  });
  if (found) throw found;
}

class Converter {
  constructor(ctx) { this.ctx = ctx; this.pendingMethods = []; }

  /**
   * ラムダ式（Phase 6b。ADR-010 の追記）→ LambdaExpression。captures：[x]・[&x]（list）と [=]・[&]（captureDefault）。
   * returnType：-> 型（書いていなければ null。静的な検査が return から決める）
   */
  lambda(n) {
    const ctx = this.ctx;
    const ks = kids(n);
    const capNode = ks.find(k => k.name === 'LambdaCaptureSpecifier');
    const fd = ks.find(k => k.name === 'AbstractFunctionDeclarator');
    const bodyNode = ks.find(k => k.name === 'CompoundStatement');
    const captures = [];
    let captureDefault = null;
    // キャプチャを , で区切る（かっこの中の , では区切らない）
    const items = [[]];
    let depth = 0;
    for (const t of ctx.tokens(capNode.from + 1, capNode.to - 1)) {
      if ('([{'.includes(t.v)) depth++;
      if (')]}'.includes(t.v)) depth--;
      if (t.v === ',' && depth === 0) items.push([]); else items.at(-1).push(t);
    }
    for (const it of items.filter(x => x.length)) {
      if (it.length === 1 && (it[0].v === '=' || it[0].v === '&')) { captureDefault = it[0].v; continue; }
      // 初期化つきのキャプチャ（[m = k + 1]。C++14）：外の式の値で初期化した、ラムダ式の中だけの変数
      if (it.length >= 3 && it[0].t === 'id' && it[1].v === '=') {
        captures.push({ name: it[0].v, byRef: false, init: this.exprIn(it[2].from, it.at(-1).to), loc: ctx.pm.loc(it[0].from) });
        continue;
      }
      const byRef = it[0].v === '&';
      const nameTok = byRef ? it[1] : it[0];
      if (nameTok?.v === 'this' || nameTok?.t !== 'id' || it.length !== (byRef ? 2 : 1)) {
        throw ctx.unsupported(`ラムダ式のこのキャプチャ（${it.map(t => t.v).join(' ')}）`, it[0].from, 'this kind of lambda capture');
      }
      captures.push({ name: nameTok.v, byRef, loc: ctx.pm.loc(nameTok.from) });
    }
    let params = [], returnType = null;
    if (fd) {
      const plist = kids(fd).find(k => k.name === 'ParameterList');
      const ps = this.params(plist);
      if (ps.variadic) throw ctx.unsupported('ラムダ式の可変長引数（...）', plist.from, 'a variadic lambda');
      params = ps.params;
      if (params.some(p => !p.name)) throw ctx.syntaxError('ラムダ式の引数には名前が必要です', fd.from, 'expected identifier');
      const trailing = kids(fd).find(k => k.name === 'TrailingReturnType');
      if (trailing) {
        const tk = kids(trailing).filter(k => k.name !== '->');
        const ai = tk.findIndex(k => k.name.startsWith('Abstract'));
        const base = this.baseType(ai >= 0 ? tk.slice(0, ai) : tk);
        returnType = ai >= 0 ? this.abstractDeclarator(tk[ai], base) : base;
      }
      if (/\bmutable\b/.test(text(ctx, fd))) throw ctx.unsupported('mutable のラムダ式', fd.from, 'mutable lambdas');
    }
    if (params.some(p => p.type === T.auto)) throw ctx.unsupported('auto の引数のラムダ式（ジェネリックラムダ）', n.from, 'generic lambdas');
    const body = this.block(bodyNode);
    body.functionBody = true;
    return ctx.node('LambdaExpression', n.from, n.to, {
      captures, captureDefault, returnType, body, bodyEnd: ctx.pm.loc(bodyNode.to - 1),
      params: params.map(p => ({ type: 'Identifier', name: p.name, ctype: p.type, loc: p.loc })),
    });
  }

  /** クラスの定義の中で作ったメンバー関数（プログラムの本体に関数として置く） */
  takeMethods() {
    const m = this.pendingMethods;
    this.pendingMethods = [];
    return m;
  }

  /**
   * int a[3]{4, 5, 6};（配列を { } で初期化する宣言）：@lezer/cpp は配列の名前の関数の定義と読む。宣言として読み直す
   * （そうでなければ null）
   */
  arrayBraceDecl(n, global) {
    const ctx = this.ctx;
    if (ctx.lang !== 'cpp' || !isArrayBraceDef(n)) return null;
    const fk = kids(n);
    const ad = fk.find(k => k.name === 'ArrayDeclarator');
    const body = fk.find(k => k.name === 'CompoundStatement');
    const r = this.declarator(ad, this.baseType(fk.slice(0, fk.indexOf(ad))));
    const p = new ExprParser(ctx, ctx.tokens(body.from, body.to), body.to);
    const init = p.parseInitializer();
    let ctype = r.type;
    regroupBraces(ctx, init, ctype);
    if (ctype.length == null) ctype = array(ctype.of, initListLength(init));
    const isConst = fk.slice(0, fk.indexOf(ad)).some(k => text(ctx, k) === 'const' || k.name === 'constexpr');   // const int a[3]{1, 2, 3};（ADR-025）
    const decl = ctx.node('VariableDeclarator', ad.from, body.to, {
      id: ctx.node('Identifier', r.nameNode.from, r.nameNode.to, { name: r.name }), ctype, init, isConst,
    });
    return ctx.node('VariableDeclaration', n.from, body.to, { kind: isConst ? 'const' : 'let', declarations: [decl], static: false, global });
  }

  /** プログラムの直下 */
  top(n) {
    const ctx = this.ctx;
    ctx.globalConstInts = ctx.constInts;
    ctx.constInts = new Map(ctx.constInts);
    const out = this.topNode(n);
    // 関数の引数などの名前は、その関数の中だけで定数を隠す（const int N = 5; の宣言のときだけ、足したものを残す。ADR-053）
    if (n.name !== 'Declaration' || !out.some(d => d.type === 'VariableDeclaration')) ctx.constInts = ctx.globalConstInts;
    ctx.globalConstInts = ctx.constInts;
    return out;
  }

  topNode(n) {
    const ctx = this.ctx;
    switch (n.name) {
      case 'PreprocDirective': this.preproc(n); return [];
      case 'FunctionDefinition': return [this.arrayBraceDecl(n, true) ?? this.functionDef(n)];
      case 'Declaration': { const d = this.declaration(n, true); return [...this.takeMethods(), d].filter(Boolean); }
      case 'TypeDefinition': this.typedef(n); return this.takeMethods();
      case 'StructSpecifier': case 'EnumSpecifier': case 'ClassSpecifier': this.baseType([n]); return this.takeMethods();
      case 'UnionSpecifier': throw ctx.unsupported('共用体（union）', n.from, 'unions');
      case ';': return [];
      case 'UsingDeclaration': this.using(n); return [];
      case 'AliasDeclaration': this.alias(n); return this.takeMethods();
      case 'TemplateDeclaration': return this.templateDecl(n);
    }
    if (n.name.startsWith('Preproc')) { this.preproc(n); return []; }
    // int g[3]{1, 2, 3}; の終わりの ;（@lezer/cpp は関数の定義のあとの空の文と読む）
    if (text(ctx, n).trim() === ';' && ctx.lang === 'cpp' && n.prevSibling?.name === 'FunctionDefinition' && isArrayBraceDef(n.prevSibling)) return [];
    // x = 3;（関数の外の代入）：gcc は型のない宣言（int x = 3）と読んで警告する（gcc 14 からはエラー）
    const src = text(ctx, n);
    throw ctx.syntaxError(`ここに「${src.split('\n')[0].slice(0, 20)}」は書けません（関数の外に書けるのは、宣言と関数の定義です）`, n.from,
      /^\s*[A-Za-z_]\w*\s*=[^=]/.test(src) ? 'data definition has no type or storage class' : 'expected declaration');
  }

  /**
   * template <typename T> …（ADR-018。台帳 XR-025）。型パラメータは typename・class だけ。中身は関数（関数テンプレート）か
   * クラス（クラステンプレート）。どちらも、決まった型引数ごとに、型パラメータをその型に結び付けて木を変換し直して実体を作る
   * （本物の C++ の実体化と同じ考え方。実体の名前は maxOf<int>・Stack<int>）
   */
  templateDecl(n) {
    const ctx = this.ctx;
    const ks = kids(n);
    const plist = ks.find(k => k.name === 'TemplateParameterList');
    const tparams = [];
    for (const p of kids(plist).filter(k => !['<', '>', ','].includes(k.name))) {
      const src = text(ctx, p);
      if (p.name !== 'TypeParameterDeclaration' || /=/.test(src)) {
        if (/=/.test(src)) throw ctx.unsupported(`既定の型引数（${src}）`, p.from, 'default template arguments');
        if (/\.\.\./.test(src)) throw ctx.unsupported(`可変個のテンプレートの引数（${src}）`, p.from, 'variadic templates');   // ADR-030
        if (/^\s*template\b/.test(src)) throw ctx.unsupported(`テンプレートを受け取るテンプレートの引数（${src}）`, p.from, 'template template parameters');
        throw ctx.unsupported(`型でないテンプレートの引数（${src}。型パラメータは typename T・class T だけ）`, p.from, 'non-type template parameters');
      }
      if (src.includes('...')) throw ctx.unsupported(`可変個の型パラメータ（${src}）`, p.from, 'variadic templates');
      const id = kids(p).find(k => k.name === 'TypeIdentifier');
      if (!id) throw ctx.syntaxError('型パラメータの名前がありません（template <typename T> のように書きます）', p.from, "expected identifier before '>' token");
      tparams.push(text(ctx, id));
    }
    if (!tparams.length) throw ctx.unsupported('テンプレートの特殊化（template <>）', n.from, 'explicit template specializations');
    const inner = ks.find(k => !['template', 'TemplateParameterList', ';'].includes(k.name));
    if (inner?.name === 'FunctionDefinition') return this.functionTemplate(n, inner, tparams);
    if (inner?.name === 'ClassSpecifier' || inner?.name === 'StructSpecifier') {
      const tagNode = kids(inner).find(k => k.name === 'TypeIdentifier');
      if (!tagNode || !kids(inner).some(k => k.name === 'FieldDeclarationList')) {
        throw ctx.unsupported('クラステンプレートの宣言だけ（template <typename T> class Stack;）', inner.from, 'class template declarations without a definition');
      }
      const name = text(ctx, tagNode);
      if (ctx.classTemplates.has(name) || ctx.typedefs.has(name)) throw ctx.syntaxError(`クラス ${name} の定義が 2 つあります`, inner.from, `redefinition of 'class ${name}'`);
      ctx.classTemplates.set(name, { tparams, node: inner });
      return [];
    }
    throw ctx.unsupported(`テンプレートのこの書き方（${text(ctx, inner ?? n).split('\n')[0].slice(0, 30)}。関数テンプレートとクラステンプレートの定義だけ）`, (inner ?? n).from, 'this kind of template declaration');
  }

  /** 関数テンプレート → FunctionTemplate（引数の形と、型引数から実体を作る関数。型引数は静的な検査が決める） */
  functionTemplate(n, fdef, tparams) {
    const ctx = this.ctx;
    const ks = kids(fdef);
    const di = ks.findIndex(k => ['FunctionDeclarator', 'PointerDeclarator', 'ReferenceDeclarator'].includes(k.name));
    if (di < 0) throw ctx.syntaxError('関数の定義が正しくありません', fdef.from, 'expected declaration specifiers');
    if (ks[di].name === 'FunctionDeclarator' && kids(ks[di])[0]?.name === 'ScopedIdentifier') {
      throw ctx.unsupported('クラスの外での、クラステンプレートのメンバー関数の定義（メンバー関数はクラスの中で定義します）', fdef.from, 'out-of-class definitions of class template members');
    }
    if (di === 0) throw ctx.syntaxError('関数の戻り値の型がありません（T maxOf(T a, T b) のように、名前の前に型を書きます）', fdef.from, "return type defaults to 'int'");
    // 引数の形：型パラメータを、型パラメータの型（tparam）に結び付けて読む
    const generic = new Map(tparams.map(t => [t, tparam(t)]));
    let pattern;
    this.generic = (this.generic ?? 0) + 1;
    try {
      pattern = ctx.withTypes(generic, () => this.declarator(ks[di], this.baseType(ks.slice(0, di))));
    } finally { this.generic--; }
    const name = pattern.name;
    if (pattern.variadic) throw ctx.unsupported('関数テンプレートの可変長引数（...）', pattern.plist?.from ?? fdef.from, 'a variadic function template');   // ADR-032
    if (ctx.funcTemplates.has(name)) throw ctx.unsupported(`関数テンプレートの多重定義（同じ名前 ${name} の関数テンプレートを 2 つ書くこと）`, fdef.from, 'overloaded function templates');
    if (!isFunc(pattern.type)) throw ctx.syntaxError('関数の定義が正しくありません', fdef.from, "expected '=', ',', ';', 'asm' or '__attribute__' before '{' token");
    const instances = new Map();
    const tpl = {
      name, tparams, loc: ctx.pm.loc(fdef.from),
      params: pattern.type.params, ret: pattern.type.ret, paramInfo: pattern.params,
      /** types（型パラメータの順の型）の実体。{ fn, fresh }（fresh：いま作った） */
      instantiate: (types) => {
        const key = `${name}<${types.map(t => typeName(t)).join(', ')}>`;
        let fn = instances.get(key);
        if (fn) return { fn, fresh: false };
        fn = ctx.withTypes(new Map(tparams.map((t, i) => [t, types[i]])), () => this.functionDef(fdef));
        fn.id = { ...fn.id, name: key };
        fn.key = key;
        fn.template = { name, args: types };
        instances.set(key, fn);
        return { fn, fresh: true };
      },
    };
    ctx.funcTemplates.set(name, tpl);
    return [ctx.node('FunctionTemplate', n.from, n.to, { name, template: tpl })];
  }

  /**
   * クラステンプレートの実体（Stack<int>）。同じ型引数なら同じ型。クラスの本体を、型パラメータとクラスの名前（Stack は
   * この実体を指す）を結び付けて変換し直す。メンバー関数は pendingMethods に入る（プログラムの本体に関数として置く）
   */
  instantiateClass(name, types, pos) {
    const ctx = this.ctx;
    const tpl = ctx.classTemplates.get(name);
    if (types.length !== tpl.tparams.length) {
      throw ctx.syntaxError(`クラステンプレート ${name} の < > の中には型を ${tpl.tparams.length} つ書きます`, pos,
        `wrong number of template arguments (${types.length}, should be ${tpl.tparams.length})`);
    }
    // 関数テンプレートの引数の形の中（Stack<T>）：まだ実体を作らない
    if (types.some(hasTparam)) return tinst(name, types);
    const key = `${name}<${types.map(t => typeName(t)).join(', ')}>`;
    const have = ctx.structs.get(key);
    if (have) return have;
    const st = tagType(ctx, 'struct', key, pos);
    st.templateName = name;
    st.template = { name, args: types };
    const bindings = new Map(tpl.tparams.map((t, i) => [t, types[i]]));
    bindings.set(name, st);   // クラスの中の Stack は、この実体（注入されたクラス名）
    ctx.withTypes(bindings, () => this.structSpec(tpl.node, key));
    return st;
  }

  /**
   * using namespace std;（C++）。スレッド（ADR-048）：using namespace std::chrono;（milliseconds などの型の名前）と、
   * using namespace std::chrono_literals;・std::literals;（100ms の書き方。using namespace std; でも使える）。ほかの using はまだ
   */
  using(n) {
    const ctx = this.ctx;
    const src = text(ctx, n).trim().replace(/\s+/g, ' ').replace(/ ?:: ?/g, '::');
    if (/^using namespace std ?;$/.test(src)) {
      ctx.usingStd = true;
      // スレッドの型の名前（thread・mutex・lock_guard・unique_lock）：ヘッダーを含めていれば、型の名前として引ける
      for (const [name, [type, headers]] of Object.entries(THREAD_TYPES)) if (headers.some(h => ctx.includes.has(h)) && !ctx.typedefs.has(name)) ctx.typedefs.set(name, type);
      return;
    }
    const m = src.match(/^using namespace (std::)?(chrono|chrono_literals|literals|literals::chrono_literals|chrono::literals) ?;$/);
    if (m && (m[1] || ctx.usingStd) && CHRONO_HEADERS.some(h => ctx.includes.has(h))) {
      ctx.chronoLiterals = true;
      if (m[2] === 'chrono') for (const [k, t] of Object.entries(DURATIONS)) if (!ctx.typedefs.has(k)) ctx.typedefs.set(k, t);
      return;
    }
    throw ctx.unsupported(`using（${text(ctx, n).trim()}）`, n.from, `this using-declaration`);
  }

  /** 知らないヘッダー：標準のヘッダーなら「まだ対応していません」、そうでなければ、つづりの誤りか別のライブラリか分からない（ADR-053） */
  unknownHeader(h, pos) {
    const ctx = this.ctx;
    if (isStdHeader(ctx.lang, h)) return ctx.existsButLater(`ヘッダー <${h}>`, pos, `the header <${h}>`);
    if (SYSTEM_HEADERS.test(h)) return ctx.unsupported(`ヘッダー <${h}>`, pos, `the header <${h}>`);   // 標準ではないが、Linux の gcc・g++ にあるもの
    return ctx.syntaxError(`ヘッダー <${h}> が見つかりません（つづりを確かめてください。まだ対応していないだけかもしれません）`, pos,
      `${h}: No such file or directory (<${h}>: check the spelling; it may also just not be supported yet)`);
  }

  preproc(n) {
    const ctx = this.ctx;
    const line = text(ctx, n).trim();
    let m;
    if ((m = line.match(/^#\s*include\s*<([^>]+)>/))) {
      if (ctx.lang === 'cpp') {
        if (!(m[1] in CPP_HEADERS)) throw this.unknownHeader(m[1], n.from);
        ctx.includes.add(m[1]);
        if (CPP_HEADERS[m[1]]) ctx.include(CPP_HEADERS[m[1]]);
        ctx.includeTypedefs(m[1]);
        return;
      }
      if (!KNOWN_HEADERS.has(m[1])) throw this.unknownHeader(m[1], n.from);
      ctx.include(m[1]);
      ctx.includeTypedefs(m[1]);
      return;
    }
    if (/^#\s*include\s*"/.test(line)) throw ctx.unsupported('自分のヘッダー（#include "…"）', n.from, 'user headers (#include "...")');
    if ((m = line.match(/^#\s*define\s+([A-Za-z_]\w*)(\(([^)]*)\))?(.*)$/s))) {
      const params = m[2] ? m[3].split(',').map(s => s.trim()).filter(Boolean) : null;
      if (params?.some(p => p === '...')) throw ctx.unsupported('可変長引数のマクロ', n.from, 'variadic macros');
      if (/#/.test(m[4])) throw ctx.unsupported('マクロの # と ##', n.from, 'the # and ## operators in macros');
      ctx.defineMacro(m[1], params, m[4].replace(/\\\n/g, ' '), n.from);
      return;
    }
    throw ctx.unsupported(`前処理の指令（${line.split(/\s/)[0]}）`, n.from, `the preprocessing directive ${line.split(/\s/)[0]}`);
  }

  /** using I = int;（関数の外・中。typedef int I; と同じ。ADR-053） */
  alias(n) {
    const ctx = this.ctx;
    const nameNode = kids(n).find(k => k.name === 'TypeIdentifier');
    const td = kids(n).find(k => k.name === 'TypeDescriptor');
    if (!nameNode || !td || /[[(]/.test(text(ctx, td).replace(/<.*>/s, ''))) throw ctx.unsupported(`この形の型の別名（${text(ctx, n).split('\n')[0].slice(0, 40)}）`, n.from, 'this form of type alias declaration');
    const type = this.typeDescriptor(td);
    if (type.kind === 'struct' && !type.alias) type.alias = text(ctx, nameNode);
    ctx.typedefs.set(text(ctx, nameNode), type);
  }

  typedef(n) {
    const ctx = this.ctx;
    const ks = kids(n).filter(k => k.name !== 'typedef');
    const declIdx = ks.findIndex(k => this.isDeclarator(k) || k.name === 'TypeIdentifier' && ks.indexOf(k) > 0);
    const base = this.baseType(ks.slice(0, declIdx));
    for (const d of ks.slice(declIdx).filter(k => k.name !== ',')) {
      const { name, type } = this.declarator(d, base);
      if (type.kind === 'struct' && !type.alias) type.alias = name;
      ctx.typedefs.set(name, type);
    }
  }

  /** C++ の const int N = 5; の値を覚える（配列の大きさ・case の値に使える。ADR-053）。初期化子が定数の式でなければ覚えない */
  constInt(name, decl, init) {
    const type = decl.ctype;
    const ctx = this.ctx;
    if (ctx.lang !== 'cpp' || !init || init.initList || !(isInteger(type) || type === T.auto)) return;
    const v = constValue(ctx, init);
    if (v !== null) ctx.constInts.set(name, { value: type === T.auto ? v : (type.signed ? BigInt.asIntN : BigInt.asUintN)(type.size * 8, v), decl });
  }

  isDeclarator(k) {
    return ['Identifier', 'PointerDeclarator', 'ArrayDeclarator', 'FunctionDeclarator', 'InitDeclarator', 'ParenthesizedDeclarator',
      'FieldIdentifier', 'ReferenceDeclarator', 'ScopedIdentifier', 'StructuredBindingDeclarator'].includes(k.name);   // auto [a, b];（ADR-035）
  }

  /** 型の指定のノードの列 → 型 */
  baseType(specs) {
    const ctx = this.ctx;
    const words = [];
    for (const s of specs) {
      switch (s.name) {
        case 'PrimitiveType': {
          // size_t・int32_t など（lezer は組み込みの型の語と読む）は、ヘッダーが定める typedef の名前（ADR-041）
          const v = text(ctx, s);
          if (!PRIMITIVE_WORDS.has(v)) {
            if (!ctx.typedefs.has(v)) throw ctx.syntaxError(unknownTypeJa(ctx, v, s.from), s.from, `unknown type name '${v}'`);
            words.push({ t: 'base', type: ctx.typedefs.get(v) });
            break;
          }
          words.push({ t: 'word', v, from: s.from });
          break;
        }
        case 'SizedTypeSpecifier': for (const k of kids(s)) words.push({ t: 'word', v: text(ctx, k), from: k.from }); break;
        case 'TemplateType': words.push({ t: 'base', type: this.templateType(s) }); break;
        case 'ScopedTypeIdentifier': {
          // std::string（C++。ADR-009 の追記 5a）。ほかの名前空間の型はまだ
          const name = text(ctx, s).replace(/\s+/g, '');
          if (ctx.lang === 'cpp' && name === 'std::string') { words.push({ t: 'base', type: T.string }); break; }
          if (ctx.lang === 'cpp' && (name === 'std::ostream' || name === 'std::istream')) { words.push({ t: 'base', type: name === 'std::ostream' ? T.ostream : T.istream }); break; }
          if (ctx.lang === 'cpp' && EXCEPTIONS[name.replace(/^std::/, '')] && name.startsWith('std::') && excVisible(ctx, name.slice(5))) { words.push({ t: 'base', type: EXCEPTIONS[name.slice(5)] }); break; }
          // std::size_t・std::int32_t（ADR-041）
          if (ctx.lang === 'cpp' && name.startsWith('std::') && (STD_TYPEDEF_NAMES.has(name.slice(5)) || ctx.stdTypedefs.has(name.slice(5)))) {
            const t = ctx.stdTypedefs.get(name.slice(5));
            if (!t) throw ctx.syntaxError(`std::${name.slice(5)} を使うには、それを定めるヘッダー（<cstdint> など）を含めます`, s.to - (name.length - 5), `'${name.slice(5)}' is not a member of 'std'`);
            words.push({ t: 'base', type: t });
            break;
          }
          if (ctx.lang === 'cpp' && name === 'std::va_list' && ctx.includes.has('stdarg.h')) { words.push({ t: 'base', type: T.valist }); break; }   // <cstdarg>（ADR-032）
          // vector<int>::iterator・string::const_iterator・map<K, V>::iterator・set<T>::iterator（ADR-038）
          const im = ctx.lang === 'cpp' && name.match(/::(const_)?iterator$/);
          if (im) {
            const head = kids(s)[0];
            const ht = head?.name === 'TemplateType' ? this.templateType(head) : null;
            const hn = head ? text(ctx, head).replace(/\s+/g, '') : '';
            const cont = ht ?? ((hn === 'std::string' || (hn === 'string' && ctx.usingStd && !ctx.typedefs.has('string'))) ? T.string : null);
            if (cont && (cont === T.string || (cont.kind === 'vector' && (!cont.adapter || cont.adapter === 'set')) || cont.kind === 'map')) { words.push({ t: 'base', type: iterType(cont, !!im[1], true) }); break; }
          }
          if (ctx.lang === 'cpp' && ctx.structs.get(name)?.enclosing) { words.push({ t: 'base', type: ctx.structs.get(name) }); break; }   // Range::Iter（クラスの中のクラス。ADR-039）
          if (ctx.lang === 'cpp' && ctx.memberTypes.has(name)) { words.push({ t: 'base', type: ctx.memberTypes.get(name) }); break; }   // R::iterator（クラスの中の型の別名。ADR-039）
          // std::thread・std::mutex・std::chrono::milliseconds（ADR-048）
          const tn = ctx.lang === 'cpp' ? (name.startsWith('std::') ? name.slice(5) : ctx.usingStd && name.startsWith('chrono::') ? name : null) : null;
          const tt = tn && threadStdType(ctx, tn, s.from);
          if (tt) { words.push({ t: 'base', type: tt }); break; }
          if (ctx.lang === 'cpp' && /^std::\w+$/.test(name)) {
            const lib = ctx.libraryName(name, s.from);
            if (lib?.error) throw lib.error;
            throw ctx.syntaxError(`型 ${name} が見つかりません（${lib ? `${name} を使うには、<${lib.header}> を #include します` : 'つづりを確かめてください'}）`, s.to - (name.length - 5), `'${name.slice(5)}' is not a member of 'std'`);
          }
          throw ctx.unsupported(`型 ${name}`, s.from, `the type ${name}`);
        }
        case 'TypeIdentifier': {
          const name = text(ctx, s);
          if (ctx.lang === 'cpp' && name === 'string' && ctx.usingStd && !ctx.typedefs.has(name)) { words.push({ t: 'base', type: T.string }); break; }
          // ostream &os（operator<< の引数・戻り値。Phase 7c）
          if (ctx.lang === 'cpp' && (name === 'ostream' || name === 'istream') && ctx.usingStd && !ctx.typedefs.has(name)) { words.push({ t: 'base', type: name === 'ostream' ? T.ostream : T.istream }); break; }
          if (ctx.lang === 'cpp' && EXCEPTIONS[name] && ctx.usingStd && !ctx.typedefs.has(name) && excVisible(ctx, name)) { words.push({ t: 'base', type: EXCEPTIONS[name] }); break; }
          // stringstream ss;（#include <sstream> を忘れた。<iostream> は型の名前だけを知っているので、g++ は「中身が分からない型」と言う。ADR-052）
          if (ctx.lang === 'cpp' && ctx.usingStd && !ctx.typedefs.has(name) && THREAD_TYPES[name]?.[1][0] === 'sstream' && ctx.includes.has('iostream')) {
            const v = /^\s*(\w+)/.exec(ctx.src.slice(s.to));
            throw ctx.syntaxError(`${name} を使うには #include <sstream> が必要です`, s.from, v ? `aggregate 'std::${name} ${v[1]}' has incomplete type and cannot be defined` : `invalid use of incomplete type 'std::${name}'`);
          }
          if (TYPE_WORDS.has(name)) { words.push({ t: 'word', v: name, from: s.from }); break; }   // _Bool（lezer は型の名前と読む）
          if (!ctx.typedefs.has(name) && ctx.classTemplates.has(name)) {
            throw ctx.syntaxError(`クラステンプレート ${name} は、${name}<int> のように < > の中に型を書いて使います`, s.from, 'class template argument deduction failed:');   // g++（C++17）はクラスの型引数を初期化子から決めようとして失敗する
          }
          // pair p(1, 2);・vector v = {1, 2};（C++17 のクラステンプレートの引数の推論）はまだ（ADR-033）
          if (ctx.lang === 'cpp' && TEMPLATES.has(name) && ctx.usingStd && !ctx.typedefs.has(name)) throw ctx.unsupported(`< > を書かない ${name}（${name}<int, int> のように型を書きます）`, s.from, `class template argument deduction for '${name}'`);
          // <pthread.h> の、段階 3 でまだ扱わない型（pthread_attr_t・pthread_rwlock_t など。ADR-048 の追記）
          if (ctx.lang === 'c' && !ctx.typedefs.has(name) && ctx.includes.has('pthread.h') && /^pthread_\w+_t$/.test(name)) throw ctx.existsButLater(name, s.from, `'${name}'`);
          if (!ctx.typedefs.has(name)) throw ctx.syntaxError(unknownTypeJa(ctx, name, s.from), s.from, `unknown type name '${name}'`);
          words.push({ t: 'base', type: ctx.typedefs.get(name) });
          break;
        }
        case 'StructSpecifier': case 'ClassSpecifier': words.push({ t: 'base', type: ctx.nestedSpecs.get(s.from) ?? this.structSpec(s) }); break;   // クラスの中のクラスは読んだもの（ADR-039）
        case 'EnumSpecifier': words.push({ t: 'base', type: this.enumSpec(s) }); break;
        case 'UnionSpecifier': throw ctx.unsupported('共用体（union）', s.from, 'unions');
        case 'const': case 'volatile': case 'TypeQualifier': case 'constexpr': break;   // constexpr：変数は const、関数はふつうの関数（ADR-053）
        case 'auto':
          if (ctx.lang === 'cpp') { words.push({ t: 'base', type: T.auto }); break; }   // C++ の auto（ADR-009 の追記 5a）
          break;
        case 'static': case 'extern': case 'StorageClassSpecifier': case 'register': case 'inline': break;
        default:
          if (ctx.lang === 'c' && text(ctx, s) === '_Atomic') { words.push({ t: 'word', v: '_Atomic', from: s.from }); break; }   // C11 の _Atomic int（ADR-048 段階 3 ★13）
          // decltype(x)：ラムダ式の変数のほかはまだ（構文エラーとは言わない。ADR-036 で見つけた）
          if (ctx.lang === 'cpp' && /^decltype\b/.test(text(ctx, s))) {
            // decltype(cmp)：auto で宣言したラムダ式の変数の型（priority_queue・set の比べ方の型引数。ADR-037）
            const m = text(ctx, s).match(/^decltype\s*\(\s*([A-Za-z_]\w*)\s*\)$/);
            const lam = m && ctx.lambdaVars.get(m[1]);
            if (lam) { words.push({ t: 'base', type: lambdaType(lam, m[1]) }); break; }
            throw ctx.unsupported('decltype（ラムダ式の変数の decltype(cmp) を priority_queue・set の比べ方に使うことだけができます）', s.from, 'decltype');
          }
          throw ctx.syntaxError(`型の指定が正しくありません（${text(ctx, s)}）`, s.from, `expected declaration specifiers before '${text(ctx, s)}'`);
      }
    }
    // const の有無（参照の宣言が使う。const int &r は式の結果にも結び付けられる。ADR-009 の追記 5a）
    this.lastConst = specs.some(s => text(ctx, s) === 'const' || (s.name === 'TypeQualifier' && text(ctx, s) === 'const'));
    return specifierType(ctx, words, specs[0]?.from ?? 0);
  }

  structSpec(s, tagOverride = null) {
    const constInts = this.ctx.constInts;   // static const int MAX = 10; は、クラスの中だけで使える定数（ADR-053）
    this.ctx.constInts = new Map(constInts);
    try { return this.structBody(s, tagOverride); } finally { this.ctx.constInts = constInts; }
  }

  structBody(s, tagOverride) {
    const ctx = this.ctx;
    const tagNode = kids(s).find(k => k.name === 'TypeIdentifier');
    const list = kids(s).find(k => k.name === 'FieldDeclarationList');
    const isClass = s.name === 'ClassSpecifier';
    let st;
    if (tagOverride) {
      st = tagType(ctx, 'struct', tagOverride, s.from);   // クラステンプレートの実体（Stack<int>。ADR-018）
    } else if (tagNode) {
      st = tagType(ctx, 'struct', text(ctx, tagNode), s.from);
    } else {
      st = struct(null);
    }
    // 継承（class Dog : public Animal。Phase 7）：public の単一継承だけ
    const baseClause = kids(s).find(k => k.name === 'BaseClassClause');
    let base = null;
    if (baseClause) {
      const bk = kids(baseClause);
      const names = bk.filter(k => k.name === 'TypeIdentifier' || k.name === 'ScopedTypeIdentifier');
      if (names.length !== 1) throw ctx.unsupported('多重継承（基底クラスを 2 つ以上書くこと）', baseClause.from, 'multiple inheritance');
      if (bk.some(k => text(ctx, k) === 'virtual')) throw ctx.unsupported('仮想継承（virtual の基底クラス）', baseClause.from, 'virtual base classes');
      const acc = bk.find(k => k.name === 'Access');
      const access = acc ? text(ctx, acc) : isClass ? 'private' : 'public';
      if (access !== 'public') throw ctx.unsupported(`${access} の継承（public で継承します）`, (acc ?? baseClause).from, `${access} inheritance`);
      const bname = text(ctx, names[0]);
      base = ctx.typedefs.get(bname);
      if (!base?.fields) {
        throw ctx.syntaxError(base ? `クラス ${bname} は、まだ中身が定義されていません（基底クラスは先に定義します）` : `基底クラス ${bname} がありません`, names[0].from,
          base ? `invalid use of incomplete type 'struct ${bname}'` : `expected class-name before '{' token`);
      }
    }
    if (list) {
      if (st.fields) throw ctx.syntaxError(`struct ${st.tag} の定義が 2 つあります`, s.from, `redefinition of 'struct ${st.tag}'`);
      const fields = [];
      // C++ のクラス（ADR-009 の追記 5b）：アクセス指定・メンバー関数・コンストラクタ・デストラクタ
      const cls = ctx.lang === 'cpp' ? { name: st.tag, isClass, access: new Map(), protos: [], methods: [], statics: [] } : null;
      let access = isClass ? 'private' : 'public';
      const items = cls ? kids(list).filter(k => !['{', '}', ';'].includes(k.name)) : kids(list).filter(k => k.name === 'FieldDeclaration');
      if (cls) st.cls = cls;   // メンバー関数の本体を読む前に（本体の中で型の名前を使う）
      const nestedSaved = [];   // クラスの中のクラスの短い名前（クラスの終わりで元に戻す。ADR-039）
      for (const fd of items) {
        if (cls && fd.name === 'AccessSpecifier') { access = text(ctx, fd).replace(':', '').trim(); continue; }
        if (cls && fd.name === 'FunctionDefinition') {
          const m = this.methodNode(fd, st, access);
          cls.methods.push(m);
          cls.access.set(m.methodName, access);
          continue;
        }
        // クラスの中の型の別名（using iterator = int *;・typedef int *iterator;。ADR-039）：外からは R::iterator、クラスの中では iterator
        if (cls && fd.name === 'TypeDefinition' && kids(fd).some(k => k.name === 'EnumSpecifier' && kids(k).some(c => c.name === 'EnumeratorList'))) {
          throw ctx.unsupported('クラスの中の enum', fd.from, 'enums inside a class');   // typedef enum { NO, YES } Value;（XR-085）
        }
        if (cls && (fd.name === 'AliasDeclaration' || fd.name === 'TypeDefinition')) {
          const before = new Map(ctx.typedefs);
          if (fd.name === 'TypeDefinition') this.typedef(fd);
          else {
            const nameNode = kids(fd).find(k => k.name === 'TypeIdentifier');
            const td = kids(fd).find(k => k.name === 'TypeDescriptor');
            if (!nameNode || !td) throw ctx.unsupported(`クラスの中の ${text(ctx, fd).slice(0, 30)}`, fd.from, 'this kind of class member');
            ctx.typedefs.set(text(ctx, nameNode), this.typeDescriptor(td));
          }
          for (const [name, type] of ctx.typedefs) {
            if (before.get(name) === type) continue;
            nestedSaved.push([name, before.get(name)]);
            ctx.memberTypes.set(`${st.tag}::${name}`, type);
          }
          continue;
        }
        if (cls && fd.name === 'FieldDeclaration' && kids(fd).some(k => k.name === 'EnumSpecifier' && kids(k).some(c => c.name === 'EnumeratorList'))) {
          throw ctx.unsupported('クラスの中の enum', fd.from, 'enums inside a class');
        }
        // クラスの中のクラス（struct Iter { … };・struct Node { … } *head;。ADR-039）：型の名前は Range::Iter（gdb・g++ と同じ）。
        // クラスの中（メンバー関数の本体も）では Iter だけで書ける
        if (cls && fd.name === 'FieldDeclaration') {
          const spec = kids(fd).find(k => (k.name === 'StructSpecifier' || k.name === 'ClassSpecifier') && kids(k).some(c => c.name === 'FieldDeclarationList'));
          const tagNode = spec && kids(spec).find(k => k.name === 'TypeIdentifier');
          if (tagNode) {
            const short = text(ctx, tagNode);
            const inner = tagType(ctx, 'struct', `${st.tag}::${short}`, spec.from);
            inner.shortName = short;
            inner.enclosing = st;
            nestedSaved.push([short, ctx.typedefs.get(short)]);
            ctx.typedefs.set(short, inner);
            this.structSpec(spec, inner.tag);
            ctx.nestedSpecs.set(spec.from, inner);
            if (!kids(fd).some(k => this.isDeclarator(k))) continue;
          }
        }
        if (cls && fd.name !== 'FieldDeclaration') throw ctx.unsupported(`クラスの中の ${text(ctx, fd).split('\n')[0].slice(0, 30)}`, fd.from, 'this kind of class member');
        if (cls && kids(fd).some(k => k.name === 'FunctionDeclarator')) {
          // メンバー関数の宣言（本体はクラスの外）
          const fk = kids(fd);
          const di = fk.findIndex(k => k.name === 'FunctionDeclarator');
          // virtual（仮想関数）・override・= 0（純粋仮想関数。Phase 7）
          const specs = fk.slice(0, di).filter(k => k.name !== 'virtual');
          const ret = specs.length === 0 ? T.void : this.baseType(specs);
          const d = this.declarator(fk[di], ret);
          const pure = /=\s*0\s*;\s*$/.test(text(ctx, fd));   // = 0（の = は木の節にならない）
          cls.protos.push({
            name: d.name, ctype: d.type, params: d.params, access, loc: ctx.pm.loc(fd.from),
            virtual: fk.some(k => k.name === 'virtual') || pure, pure, override: /\b(override|final)\b/.test(text(ctx, fk[di])),
            isStatic: fk.slice(0, di).some(k => text(ctx, k) === 'static'), constMethod: /\)\s*const\b/.test(text(ctx, fk[di])),
          });
          cls.access.set(d.name, access);
          continue;
        }
        if (cls && kids(fd).some(k => text(ctx, k) === 'static')) { this.staticMember(fd, st, access); continue; }
        const fk = kids(fd);
        const di = fk.findIndex(k => this.isDeclarator(k));
        if (di < 0 && kids(fd).some(k => /^(Struct|Class)Specifier$/.test(k.name) && !kids(k).some(c => c.name === 'TypeIdentifier'))) throw ctx.unsupported('構造体の中の名前のない構造体', fd.from, 'anonymous structs');
        if (di < 0) throw ctx.syntaxError('フィールドの名前がありません', fd.from, 'declaration does not declare anything');
        const base = this.baseType(fk.slice(0, di));
        const fieldConst = this.lastConst;   // const char *name（指す先が const。ADR-026）
        for (const d of fk.slice(di).filter(k => k.name !== ',' && k.name !== ';')) {
          if (d.name === 'BitfieldClause') throw ctx.unsupported('ビットフィールド', d.from, 'bit-fields');
          if (!this.isDeclarator(d)) {
            // メンバーの初期値（int v = 1;・string s{"a"};。C++11。コンストラクタで初期化しなかったときの値）
            if (!cls || !fields.length) {
              throw ctx.syntaxError('C の構造体のフィールドには初期値を書けません（変数を作るときに { … } で初期化します）', d.from,
                "expected ':', ',', ';', '}' or '__attribute__' before '=' token");
            }
            // { } の中は初期化子として読む（int m[2][2] = {{1, 2}, {3, 4}}; の中の { } も）
            const args = d.name === 'InitializerList'
              ? new ExprParser(ctx, ctx.tokens(d.from, d.to), d.to).parseInitializer().elements
              : [this.exprIn(d.from, d.to)];
            fields.at(-1).defaultInit = { args, brace: d.name === 'InitializerList', loc: ctx.pm.loc(d.from), range: [d.from, d.to] };
            continue;
          }
          const { name, type } = this.declarator(d, base);
          if (fields.some(f => f.name === name)) throw ctx.syntaxError(`フィールド ${name} が 2 つあります`, d.from, `duplicate member '${name}'`);
          if (isArray(type) && type.length == null) throw ctx.unsupported('長さのない配列のフィールド', d.from, 'flexible array members');
          // stringstream のフィールドはまだ（ADR-052 ★2）
          if (type.kind === 'stream' && type.sstream) throw ctx.unsupported(`${typeName(type)} のフィールド（${name}）`, d.from, `data members of type 'std::${type.name}'`);
          fields.push({ name, type, loc: ctx.pm.loc(d.from), ...(fieldConst ? { isConst: true } : {}) });
          if (cls) cls.access.set(name, access);
        }
      }
      for (const [short, prev] of nestedSaved.reverse()) { if (prev) ctx.typedefs.set(short, prev); else ctx.typedefs.delete(short); }
      // 仮想関数のあるクラス（Phase 7）：先頭に仮想関数の表へのポインタ（8 バイト）がある
      st.polymorphic = !!cls && (cls.methods.some(m => m.virtual) || cls.protos.some(p => p.virtual) || !!base?.polymorphic);
      if (st.polymorphic && base && !base.polymorphic) {
        throw ctx.unsupported('仮想関数のないクラスを基底にして、派生クラスで仮想関数を足すこと（基底クラスにも virtual の関数を書きます）', s.from, 'adding virtual functions to a class with a non-polymorphic base');
      }
      if (base) {
        for (const f of fields) {
          if (base.fields.some(b => b.name === f.name)) throw ctx.unsupported(`基底クラスと同じ名前のフィールド（${f.name}）`, list.from, 'a field with the same name as a base class field');
        }
        cls.base = base;
        defineDerived(st, base, fields, isPodLayout(base));
      } else {
        defineStruct(st, fields, st.polymorphic ? 8 : 0);
        for (const f of st.fields) f.owner = st;
        if (cls && !fields.length && !st.polymorphic) st.size = 1;   // C++ の空のクラスの大きさは 1（別々のオブジェクトが別の場所になるように）
      }
      if (cls) this.pendingMethods.push(...cls.methods);
    }
    return st;
  }

  /**
   * static のデータメンバー（static int count;・static const int LIMIT = 10;・static inline int n = 0;。ADR-023）。
   * クラスに 1 つだけある変数：名前 Counter::count の大域の変数にする（gdb の名前と同じ）。クラスの中で値を決めたもの
   * （const・constexpr・inline）は、ここで大域の変数の宣言を作る。そうでなければ、クラスの外の int Counter::count = 0; が定義
   */
  staticMember(fd, st, access) {
    const ctx = this.ctx;
    const fk = kids(fd);
    const di = fk.findIndex(k => this.isDeclarator(k));
    if (di < 0) throw ctx.syntaxError('フィールドの名前がありません', fd.from, 'declaration does not declare anything');
    if (st.templateName) throw ctx.unsupported('クラステンプレートの static のメンバー', fd.from, 'static members of class templates');
    const words = fk.slice(0, di).map(k => text(ctx, k));
    const base = this.baseType(fk.slice(0, di).filter(k => text(ctx, k) !== 'constexpr'));
    const isConst = words.includes('const') || words.includes('constexpr');
    const isInline = words.includes('inline') || words.includes('constexpr');
    const items = fk.slice(di).filter(k => k.name !== ',' && k.name !== ';');
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (!this.isDeclarator(d)) continue;
      const { name, type, nameNode } = this.declarator(d, base);
      if (isFunc(type)) continue;
      if (!isArith(type)) throw ctx.unsupported(`数の型でない static のメンバー（${name}）`, d.from, 'static data members of non-arithmetic types');
      const iv = items[i + 1] && !this.isDeclarator(items[i + 1]) ? items[i + 1] : null;
      const qualified = `${st.tag}::${name}`;
      const sm = { name, qualified, type, isConst, access, loc: ctx.pm.loc(d.from), defined: false };
      st.cls.statics.push(sm);
      st.cls.access.set(name, access);
      if (iv && !isInline && !(isConst && isInteger(type))) {
        throw isConst
          ? ctx.syntaxError(`static のメンバー ${name} は整数の型でないので、クラスの中で値を決めるには constexpr を付けます`, d.from, `'constexpr' needed for in-class initialization of static data member 'const ${typeName(type)} ${qualified}' of non-integral type [-fpermissive]`)
          : ctx.syntaxError(`static のメンバー ${name} の値は、クラスの外で決めます（int ${qualified} = 0; のように書きます。const か inline を付ければクラスの中で決められます）`, d.from, `ISO C++ forbids in-class initialization of non-const static member '${qualified}'`);
      }
      if (!iv && !isInline) continue;   // クラスの外の定義を待つ
      const init = iv ? (iv.name === 'InitializerList' ? new ExprParser(ctx, ctx.tokens(iv.from, iv.to), iv.to).parseInitializer() : this.exprIn(iv.from, iv.to)) : null;
      sm.defined = true;
      const decl = ctx.node('VariableDeclarator', d.from, (iv ?? d).to, {
        id: ctx.node('Identifier', nameNode.from, nameNode.to, { name: qualified }), ctype: type, init: init?.initList && init.elements.length <= 1 ? (init.elements[0] ?? null) : init, isConst, staticMember: sm,
      });
      if (isConst) this.constInt(name, decl, init);
      this.pendingMethods.push(ctx.node('VariableDeclaration', fd.from, fd.to, { kind: isConst ? 'const' : 'let', declarations: [decl], static: false, global: true }));
    }
  }

  /**
   * メンバー関数・コンストラクタ・デストラクタの定義（クラスの中、またはクラスの外の Counter::add）→ FunctionDeclaration。
   * 名前は Counter::add（ビュー・gdb の関数名と同じ）。owner：クラスの型、methodName：add・Counter・~Counter
   */
  methodNode(n, owner, access) {
    const ctx = this.ctx;
    const ks = kids(n);
    const oc = ks.find(k => k.name === 'OperatorCast');
    if (oc) return this.conversionNode(n, oc, owner, access);   // operator int() const（型変換の演算子。ADR-015）
    const di = ks.findIndex(k => ['FunctionDeclarator', 'PointerDeclarator', 'ReferenceDeclarator'].includes(k.name));
    const bodyNode = ks.find(k => k.name === 'CompoundStatement');
    if (di < 0 || !bodyNode) throw ctx.syntaxError('関数の定義が正しくありません', n.from, 'expected declaration specifiers');
    const specs = ks.slice(0, di).filter(k => k.name !== 'virtual' && k.name !== 'constexpr' && text(ctx, k) !== 'explicit');   // virtual は型ではない（仮想関数。Phase 7）
    const isStatic = specs.some(k => text(ctx, k) === 'static');   // static のメンバー関数（this がない。ADR-023）
    const ret = specs.length === 0 ? T.void : this.baseType(specs);
    const d = this.declarator(ks[di], ret);
    // int f(int n, ...) をメンバー関数に書くのはまだ（ふつうの関数は書ける。ADR-032）
    if (d.variadic) throw ctx.unsupported('メンバー関数の可変長引数（...）', d.plist?.from ?? n.from, 'a variadic member function');
    let name = d.name;
    // クラステンプレートの実体（ADR-018）：コンストラクタ・デストラクタの名前 Stack・~Stack は、実体の名前 Stack<int> と同じに扱う
    if (owner.templateName && (name === owner.templateName || name === `~${owner.templateName}`)) name = name.replace(owner.templateName, owner.tag);
    // クラスの中のクラス（ADR-039）：コンストラクタ・デストラクタの名前 Iter・~Iter は、型の名前 Range::Iter と同じに扱う
    else if (owner.shortName && (name === owner.shortName || name === `~${owner.shortName}`)) name = name.replace(owner.shortName, owner.tag);
    const isCtor = name === owner.tag, isDtor = name === `~${owner.tag}`;
    const virt = ks.slice(0, di).some(k => k.name === 'virtual');
    const constMethod = /\)\s*const\b/.test(text(ctx, ks[di]));   // int get() const（g++ の文面に const を付ける）
    const override = /\b(override|final)\b/.test(text(ctx, ks[di]));
    if (specs.length === 0 && !isCtor && !isDtor) throw ctx.syntaxError('関数の戻り値の型がありません', n.from, `ISO C++ forbids declaration of '${name}' with no type`);
    // 初期化リスト（: count(0), name(n)）
    const initList = [];
    const fil = ks.find(k => k.name === 'FieldInitializerList');
    for (const fi of fil ? kids(fil).filter(k => k.name === 'FieldInitializer') : []) {
      const fk = kids(fi);
      const argsNode = fk.find(k => k.name === 'ArgumentList' || k.name === 'InitializerList');
      const args = argsNode ? this.argList(argsNode) : [];
      initList.push({ name: text(ctx, fk[0]), args, loc: ctx.pm.loc(fi.from), range: [fi.from, fi.to] });
    }
    const body = this.block(bodyNode);
    body.functionBody = true;
    const qualified = `${owner.tag}::${d.name}`;   // Stack<int>::Stack（gdb の関数名と同じ）
    return ctx.node('FunctionDeclaration', n.from, n.to, {
      id: ctx.node('Identifier', d.nameNode.from, d.nameNode.to, { name: qualified }),
      params: d.params.map(p => ({ type: 'Identifier', name: p.name, ctype: p.type, loc: p.loc, arrayParam: !!p.arrayParam, defaultArg: p.defaultArg, isConst: !!p.isConst, selfConst: !!p.selfConst })),
      ctype: d.type, returnType: d.type.ret, variadic: d.variadic, static: false,
      owner, methodName: name, isCtor, isDtor, initList, access, virtual: virt, override, constMethod, isStatic,
      body, bodyEnd: ctx.pm.loc(bodyNode.to - 1),
    });
  }

  /**
   * 型変換の演算子（operator int() const・explicit operator bool() const。ADR-015）。戻り値の型を前に書かない。
   * 名前は operator int（gdb の Meter::operator int() const と同じ。ビュー・比べる道具の関数名）。変換する先は数の型だけ
   */
  conversionNode(n, oc, owner, access) {
    const ctx = this.ctx;
    const ks = kids(n);
    const ok = kids(oc);
    const decl = ok.find(k => k.name === 'AbstractFunctionDeclarator');
    const typeNodes = ok.filter(k => k.name !== 'operator' && k !== decl);
    const bodyNode = ks.find(k => k.name === 'CompoundStatement');
    if (!decl || !bodyNode || !typeNodes.length) throw ctx.syntaxError('関数の定義が正しくありません', n.from, 'expected declaration specifiers');
    const type = this.baseType(typeNodes);
    if (!isArith(type)) {
      throw ctx.unsupported(`数の型でない型（${typeName(type)}）への型変換の演算子`, oc.from, `conversion operators to '${typeName(type)}'`);
    }
    const params = kids(decl).find(k => k.name === 'ParameterList');
    if (params && kids(params).some(k => k.name === 'ParameterDeclaration')) {
      const ps = this.params(params).params.map(p => typeName(p.type).replace(/\b_Bool\b/g, 'bool').replace(/ \*/g, '*'));
      const cq = /\)\s*const\b/.test(text(ctx, decl)) ? ' const' : '';
      throw ctx.syntaxError('型変換の演算子には引数を書けません', oc.from, `'${owner.tag}::operator ${typeName(type).replace(/\b_Bool\b/, 'bool')}(${ps.join(', ')})${cq}' must have no arguments`);
    }
    const name = `operator ${typeName(type).replace(/\b_Bool\b/, 'bool')}`;
    const body = this.block(bodyNode);
    body.functionBody = true;
    return ctx.node('FunctionDeclaration', n.from, n.to, {
      id: ctx.node('Identifier', oc.from, decl.from, { name: `${owner.tag}::${name}` }),
      params: [], ctype: func(type, []), returnType: type, variadic: false, static: false,
      owner, methodName: name, isCtor: false, isDtor: false, initList: [], access, virtual: false, override: false,
      constMethod: /\)\s*const\b/.test(text(ctx, decl)), conversion: type, explicit: ks.some(k => k.name === 'ExplicitFunctionSpecifier'),
      body, bodyEnd: ctx.pm.loc(bodyNode.to - 1),
    });
  }

  /** vector<int>・vector<vector<int>>（宣言の型。ADR-009 の追記 5c） */
  templateType(s) {
    const ctx = this.ctx;
    const ks = kids(s);
    const name = text(ctx, ks[0]).replace(/\s+/g, '').replace(/^std::/, '');
    if (ctx.lang === 'cpp' && ctx.classTemplates.has(text(ctx, ks[0]))) {
      const targs = kids(ks.find(k => k.name === 'TemplateArgumentList')).filter(k => !['<', '>', ','].includes(k.name));
      if (targs.some(k => k.name !== 'TypeDescriptor')) throw ctx.unsupported(`型でないテンプレートの引数（${text(ctx, s)}）`, s.from, 'non-type template arguments');
      return this.instantiateClass(text(ctx, ks[0]), targs.map(td => this.typeDescriptor(td)), s.from);
    }
    if (ctx.lang !== 'cpp') throw ctx.unsupported(`テンプレート ${text(ctx, s)}`, s.from, `the template ${text(ctx, s)}`);
    if (!(TEMPLATES.has(name) || CMP_TEMPLATES.has(name))) {
      // 標準の名前（array<int, 3>・ostream_iterator<int>）か、つづりの誤り（vectr<int>）か（ADR-053）
      const written = text(ctx, ks[0]).replace(/\s+/g, '');
      const lib = ctx.libraryName(written, s.from);
      if (lib?.error) throw lib.error;
      const later = ctx.funcTemplates.has(name) || written.includes('::') && !written.startsWith('std::');
      if (later) throw ctx.unsupported(`テンプレート ${text(ctx, s)}`, s.from, `the template ${text(ctx, s)}`);
      throw ctx.syntaxError(`テンプレート ${written} が見つかりません（${lib ? `${written} を使うには、<${lib.header}> を #include します` : 'つづりを確かめてください'}）`, s.from,
        written.startsWith('std::') ? `'${name}' is not a member of 'std'` : `'${name}' was not declared in this scope`);
    }
    const tal = ks.find(k => k.name === 'TemplateArgumentList');
    // unique_ptr<int[]>（配列を持つスマートポインタ）はまだ（ADR-046。vector を使う）
    if (name.endsWith('_ptr') && kids(tal).some(k => k.name === 'TypeDescriptor' && /\[\s*\]\s*$/.test(text(ctx, k)))) throw ctx.unsupported(`配列を持つ ${text(ctx, s)}（vector を使います）`, s.from, `std::${name} of an array`);
    const args = kids(tal).filter(k => k.name === 'TypeDescriptor').map(td => this.typeDescriptor(td));
    // vector<stringstream> など、ストリームを要素にする入れ物はまだ（ADR-052 ★2）
    const st = args.find(t => t.kind === 'stream');
    if (st) throw ctx.unsupported(`${typeName(st)} を要素にする ${name}`, s.from, `std::${name} of 'std::${st.name}'`);
    // pair<const string, int> は map の要素の型（first は const。ADR-033）
    const constFirst = name === 'pair' && /^const\b/.test(text(ctx, kids(tal).find(k => k.name === 'TypeDescriptor')));
    templateHeader(ctx, name, s.from);
    return stdTemplate(name, args, (ja, en, unsupported) => (unsupported ? ctx.unsupported(ja, s.from, en) : ctx.syntaxError(ja, s.from, en)), constFirst);
  }

  /** テンプレートの引数の型（int・string・vector<int>・int *） */
  typeDescriptor(td) {
    const ks = kids(td);
    const specs = ks.filter(k => !/Declarator$/.test(k.name));
    let t = this.baseType(specs);
    const stars = (text(this.ctx, td).match(/\*/g) ?? []).length - (text(this.ctx, specs.at(-1)).match(/\*/g) ?? []).length;
    for (let i = 0; i < stars; i++) t = ptr(t);
    return t;
  }

  /** ( … )・{ … } の中の式の並び */
  argList(node) {
    const ctx = this.ctx;
    const toks = ctx.tokens(node.from + 1, node.to - 1);
    if (!toks.length) return [];
    const p = new ExprParser(ctx, toks, node.to - 1);
    const args = [];
    do args.push(p.parseExpr(2)); while (p.at(',') && p.next());
    if (p.peek()) throw ctx.syntaxError(`「${p.peek().v}」の前に「,」が必要です`, p.peek().from, `expected ',' before ${quoteTok(p.peek())}`);
    return args;
  }

  enumSpec(s) {
    const ctx = this.ctx;
    if (ctx.lang === 'cpp' && kids(s).some(k => k.name === 'class' || k.name === 'struct')) throw ctx.unsupported('範囲付きの列挙型（enum class）', s.from, 'enum class definitions');
    const list = kids(s).find(k => k.name === 'EnumeratorList');
    // C++ は、enum の名前だけで型になる（enum Color { RED, WHITE }; のあとの Color c。値は C と同じく int で見せる。XR-085）
    const tag = kids(s).find(k => k.name === 'TypeIdentifier');
    // enum E : int { … }（もとの型を決めた列挙型。ADR-053）：名前を型にする前に、まだと知らせる
    if (ctx.lang === 'cpp' && list && tag && /:/.test(ctx.src.slice(tag.to, list.from))) throw ctx.unsupported('もとの型を決めた列挙型（enum E : int）', s.from, 'a fixed underlying type for an enumeration');
    if (ctx.lang === 'cpp' && list && tag && !ctx.typedefs.has(text(ctx, tag))) ctx.typedefs.set(text(ctx, tag), T.int);
    if (list) {
      let next = 0;
      for (const en of kids(list).filter(k => k.name === 'Enumerator')) {
        const ek = kids(en);
        const name = text(ctx, ek[0]);
        if (ek.length > 1) {
          const eq = ctx.tokens(ek[0].to, en.to);
          const p = new ExprParser(ctx, eq.slice(1), en.to);
          next = constInt(ctx, p.parseAll());
        }
        ctx.enumConsts.set(name, next);
        next += 1;
      }
    }
    return T.int;
  }

  /**
   * 宣言子 → { name, type, params?, nameNode, init? }。型は外から内へ組み立てる（int *a[3] は「int へのポインタの、長さ 3 の配列」）
   */
  declarator(d, base) {
    const ctx = this.ctx;
    switch (d.name) {
      case 'Identifier': case 'FieldIdentifier': case 'TypeIdentifier':
        if (d.name === 'Identifier') ctx.constInts.delete(text(ctx, d));   // 同じ名前の変数・引数は、外の定数を隠す（ADR-053）
        return { name: text(ctx, d), type: base, nameNode: d };
      case 'DestructorName': return { name: text(ctx, d).replace(/\s+/g, ''), type: base, nameNode: d };
      case 'OperatorName': {   // operator+ など（演算子の多重定義。Phase 7c。ADR-012）
        const name = text(ctx, d).replace(/\s+/g, '');
        if (!OVERLOADABLE.has(name)) throw ctx.unsupported(`演算子 ${name} の多重定義`, d.from, `overloading ${name}`);
        return { name, type: base, nameNode: d };
      }
      case 'ScopedIdentifier': {   // Counter::add（クラスの外のメンバー関数の定義。C++）
        const sk = kids(d);
        return { name: text(ctx, sk.at(-1)).replace(/\s+/g, ''), type: base, nameNode: d, owner: text(ctx, sk[0]) };
      }
      case 'PointerDeclarator': {
        const inner = kids(d).find(k => this.isDeclarator(k) || k.name === 'TypeIdentifier');
        if (!inner) return { name: null, type: ptr(base), nameNode: null };
        const r = this.declarator(inner, ptr(base));
        if (inner.name === 'Identifier' && kids(d).some(k => k.name === 'const')) r.selfConst = true;   // int *const p（ポインタそのものが const。ADR-026）
        return r;
      }
      case 'ArrayDeclarator': {
        const ks = kids(d);
        const inner = ks[0];
        const lb = ks.find(k => k.name === '[');
        const rb = ks.findLast(k => k.name === ']');
        let length = null;
        if (lb && rb && rb.from > lb.to) {
          const toks = ctx.tokens(lb.to, rb.from);
          if (toks.length) {
            const e = new ExprParser(ctx, toks, rb.from).parseAll();
            const v = constValue(ctx, e);
            // 大きさが定数でない配列（int a[n]。C99 の可変長の配列）。gcc は通す。MVP では扱わない（ADR-004 の追記）
            if (v === null && ctx.lang === 'cpp' && e.type === 'CallExpression') throw ctx.unsupported('constexpr の関数で決める配列の大きさ', lb.to, 'array sizes computed by constexpr functions');
            if (v === null) throw ctx.unsupported('可変長の配列（大きさが定数でない配列。int a[n] など）', lb.to, 'variable length arrays');
            length = Number(v);
          }
          if (length !== null && length <= 0) {
            throw ctx.syntaxError(`配列の長さは 1 以上にします（${length}）`, lb.to, length < 0 ? `size of array is negative` : 'zero-size array');
          }
        }
        return this.declarator(inner, array(base, length));
      }
      case 'FunctionDeclarator': {
        const ks = kids(d);
        const plist = ks.find(k => k.name === 'ParameterList');
        const { params, variadic } = this.params(plist);
        const inner = ks[0];
        const r = this.declarator(inner, func(base, params.map(p => p.type), variadic));
        // 関数へのポインタ（int (*f)(int, int)。Phase 6a）：名前の型は関数でなくポインタ。引数の名前は関数の定義のものではない。
        // 関数へのポインタを返す関数（int (*pick(void))(int, int)）：引数は内側の pick(void) のもの（外側は返す型の引数）
        if (!isFunc(r.type) || r.params) return r;
        return { ...r, params, variadic, plist };
      }
      case 'ParenthesizedDeclarator': {
        // かっこの付いた宣言子：関数へのポインタ（(*f)(…)。外側が関数の宣言子のとき）だけ扱う。配列へのポインタ（int (*p)[3]）はまだ
        const inner = kids(d).find(k => this.isDeclarator(k));
        if (!isFunc(base) || !inner) throw ctx.unsupported('かっこの付いた宣言子（配列へのポインタ int (*p)[3] など）', d.from, 'parenthesized declarators');
        return this.declarator(inner, base);
      }
      case 'ReferenceDeclarator': {
        if (ctx.lang !== 'cpp') throw ctx.syntaxError('C では参照（&）は使えません', d.from, "expected identifier or '(' before '&' token");
        if (isRef(base)) throw ctx.syntaxError('参照の参照は作れません', d.from, 'cannot declare reference to reference');
        // const int &r（const の付いた型への参照）は、値（式の結果）にも結び付けられる
        const r = ref(base, this.lastConst);
        const inner = kids(d).find(k => this.isDeclarator(k));
        return inner ? this.declarator(inner, r) : { name: null, type: r, nameNode: null };
      }
      case 'InitDeclarator': return this.declarator(kids(d)[0], base);
    }
    throw ctx.syntaxError(`宣言が正しくありません（${text(ctx, d)}）`, d.from, `expected identifier or '(' before '${text(ctx, d)}'`);
  }

  /**
   * 名前のない宣言子（引数の int *・char **・int[]・int (*)(int)）：型 base から、宣言子の形に沿って型を作る（Phase 6a）。
   * 名前のある宣言子（declarator）と同じく、外側の形から先に当てる
   */
  abstractDeclarator(d, base) {
    const ctx = this.ctx;
    const inner = kids(d).find(k => k.name.startsWith('Abstract'));
    switch (d.name) {
      case 'AbstractPointerDeclarator': return inner ? this.abstractDeclarator(inner, ptr(base)) : ptr(base);
      case 'AbstractArrayDeclarator': {
        const lb = kids(d).find(k => k.name === '['), rb = kids(d).findLast(k => k.name === ']');
        let length = null;
        if (lb && rb && rb.from > lb.to && ctx.tokens(lb.to, rb.from).length) {
          const v = constValue(ctx, new ExprParser(ctx, ctx.tokens(lb.to, rb.from), rb.from).parseAll());
          if (v === null) throw ctx.unsupported('可変長の配列（大きさが定数でない配列。int a[n] など）', lb.to, 'variable length arrays');
          length = Number(v);
        }
        const t = array(base, length);
        return inner ? this.abstractDeclarator(inner, t) : t;
      }
      case 'AbstractFunctionDeclarator': {
        const { params, variadic } = this.params(kids(d).find(k => k.name === 'ParameterList'));
        const t = func(base, params.map(p => p.type), variadic);
        return inner ? this.abstractDeclarator(inner, t) : t;
      }
      case 'AbstractReferenceDeclarator':   // 名前のない参照の引数（int g(std::vector<int>&, int);。XR-085）
        if (ctx.lang !== 'cpp') throw ctx.syntaxError('C では参照（&）は使えません', d.from, "expected identifier or '(' before '&' token");
        if (text(ctx, d).trim().startsWith('&&')) break;
        return ref(base, this.lastConst);
      case 'AbstractParenthesizedDeclarator':
        if (!isFunc(base) || !inner) throw ctx.unsupported('かっこの付いた宣言子（配列へのポインタ int (*p)[3] など）', d.from, 'parenthesized declarators');
        return this.abstractDeclarator(inner, base);
    }
    throw ctx.syntaxError(`型の指定が正しくありません（${text(ctx, d)}）`, d.from, `expected declaration specifiers before '${text(ctx, d)}'`);
  }

  params(plist) {
    const ctx = this.ctx;
    const params = [];
    // lezer は C の (int n, ...) の ... を木に入れないことがあるので、( ) の中の字も見る（台帳 XR-052）
    let variadic = /(?:,|\()\s*\.\.\.\s*\)$/.test(text(ctx, plist));
    // int f(...)：C17 では、... の前に名前のある引数が要る（gcc は -pedantic で警告。C23 からは書ける。ADR-031）
    if (ctx.lang === 'c' && /^\(\s*\.\.\.\s*\)$/.test(text(ctx, plist))) {
      throw ctx.syntaxError('... の前には、名前のある引数が 1 つ以上要ります（int f(int n, ...)）', plist.from + text(ctx, plist).indexOf('.'), "ISO C requires a named argument before '...' before C2X");
    }
    const ps = kids(plist).filter(k => k.name !== '(' && k.name !== ')' && k.name !== ',');
    for (const p of ps) {
      if (p.name === '...' || text(ctx, p) === '...') { variadic = true; continue; }
      const optional = p.name === 'OptionalParameterDeclaration' && ctx.lang === 'cpp';   // int k = 1（既定値。C++）
      if (p.name !== 'ParameterDeclaration' && !optional) throw ctx.syntaxError('引数の宣言が正しくありません', p.from, 'expected declaration specifiers');
      const pk = optional ? kids(p).slice(0, -1) : kids(p);
      const di = pk.findIndex(k => this.isDeclarator(k) && !(k.name === 'TypeIdentifier' && pk.indexOf(k) === 0));
      // 名前のない引数の型（int *・char **・int[]・const void *・int (*)(int)。プロトタイプ・関数へのポインタの型）
      const ai = di < 0 ? pk.findIndex(k => k.name.startsWith('Abstract')) : -1;
      const base = this.baseType(di >= 0 ? pk.slice(0, di) : ai >= 0 ? pk.slice(0, ai) : pk);
      const isConst = this.lastConst;   // const string s（return で移さない。ADR-019）
      if (di < 0) {
        if (base === T.void && ps.length === 1 && ai < 0) break;   // (void)
        let type = ai >= 0 ? this.abstractDeclarator(pk[ai], base) : base;
        if (isArray(type)) type = ptr(type.of);
        if (isFunc(type)) type = ptr(type);
        // 名前のない引数の既定値（void put(std::string, int = 3);。XR-085）
        const unnamedDefault = optional ? this.exprIn(ctx.src.indexOf('=', pk.at(-1).to) + 1, p.to) : null;
        params.push({ name: null, type, loc: ctx.pm.loc(p.from), ...(unnamedDefault ? { defaultArg: unnamedDefault } : {}), ...(isConst ? { isConst } : {}) });
        continue;
      }
      let { name, type, selfConst } = this.declarator(pk[di], base);
      // 配列の引数はポインタ（int a[] → int *a、int m[][3] → int (*m)[3]）
      const arrayParam = isArray(type);   // int a[] と書いた（sizeof(a) の注意に使う）
      if (arrayParam) type = ptr(type.of);
      if (isFunc(type)) type = ptr(type);   // 関数の型の引数は、関数へのポインタ（int g(int) → int (*g)(int)）
      const defaultArg = optional ? this.exprIn(ctx.src.indexOf('=', pk[di].to) + 1, p.to) : null;
      params.push({ name, type, loc: ctx.pm.loc(pk[di].from), arrayParam, defaultArg, isConst, ...(selfConst ? { selfConst: true } : {}) });
    }
    return { params, variadic };
  }

  functionDef(n) {
    const ctx = this.ctx;
    const ks = kids(n);
    const di = ks.findIndex(k => ['FunctionDeclarator', 'PointerDeclarator', 'ReferenceDeclarator'].includes(k.name));
    const scoped = di >= 0 && ks[di].name === 'FunctionDeclarator' && kids(ks[di])[0]?.name === 'ScopedIdentifier' ? kids(ks[di])[0] : null;
    if (scoped && ctx.lang === 'cpp') {
      const ownerName = text(ctx, kids(scoped)[0]);
      const owner = ctx.typedefs.get(ownerName);
      if (!owner?.cls) throw ctx.syntaxError(`クラス ${ownerName} がありません`, scoped.from, `'${ownerName}' has not been declared`);
      const m = this.methodNode(n, owner, null);
      const proto = owner.cls.protos.find(p => p.name === m.methodName);
      if (!proto && !m.isCtor && !m.isDtor) throw ctx.syntaxError(`クラス ${ownerName} にメンバー関数 ${m.methodName} の宣言がありません`, scoped.from, `no declaration matches '${gccTypeNameOf(m)}'`);
      m.access = owner.cls.access.get(m.methodName) ?? 'public';
      if (proto?.isStatic) m.isStatic = true;   // static はクラスの中の宣言にだけ書く（ADR-023）
      // 既定値はクラスの中の宣言に書く（定義には書かない）。宣言の既定値を定義の引数に写す
      if (proto) m.params.forEach((p, i) => { if (!p.defaultArg && proto.params[i]?.defaultArg) p.defaultArg = proto.params[i].defaultArg; });
      owner.cls.methods.push(m);
      return m;
    }
    const bodyNode = ks.find(k => k.name === 'CompoundStatement');
    if (di < 0 || !bodyNode) throw ctx.syntaxError('関数の定義が正しくありません', n.from, 'expected declaration specifiers');
    // f(void) { … }（戻り値の型がない）：C89 では int とみなしたが、C99 からは誤り（gcc 14 からはエラー）
    if (di === 0) throw ctx.syntaxError('関数の戻り値の型がありません（int f(void) のように、名前の前に型を書きます）', n.from, "return type defaults to 'int'");
    const ret = this.baseType(ks.slice(0, di));
    const retConst = this.lastConst;   // const char *name(void)（戻り値の指す先が const。ADR-027）
    const d = this.declarator(ks[di], ret);
    if (!isFunc(d.type)) throw ctx.syntaxError('関数の定義が正しくありません', n.from, "expected '=', ',', ';', 'asm' or '__attribute__' before '{' token");
    // C++ は、定義でも引数の名前を省ける（int f(int, int b) { … }。使わない引数。XR-085）
    if (ctx.lang !== 'cpp' && d.params.some(p => !p.name)) {
      const p = d.params.find(q => !q.name);
      // C17 では誤り（gcc は -pedantic で警告。C23 からは書ける）
      throw new CSyntaxError('関数の定義では、引数に名前が必要です', p.loc, 'ISO C does not support omitting parameter names in function definitions before C2X');
    }
    const body = this.block(bodyNode, d.params.map(p => p.name).filter(Boolean));
    body.functionBody = true;
    return ctx.node('FunctionDeclaration', n.from, n.to, {
      id: ctx.node('Identifier', d.nameNode.from, d.nameNode.to, { name: d.name }),
      params: d.params.map(p => ({ type: 'Identifier', name: p.name, ctype: p.type, loc: p.loc, arrayParam: !!p.arrayParam, defaultArg: p.defaultArg, isConst: !!p.isConst, selfConst: !!p.selfConst })),
      ctype: d.type,
      returnType: d.type.ret,
      retConst,
      ...(ctx.lang === 'cpp' && ks.slice(0, di).some(k => k.name === 'constexpr') && { constexpr: true }),
      variadic: d.variadic,
      static: ks.slice(0, di).some(k => text(ctx, k) === 'static'),
      body,
      bodyEnd: ctx.pm.loc(bodyNode.to - 1),
    });
  }

  /**
   * 宣言（変数・関数の宣言）→ VariableDeclaration（変数がなければ null）。
   * 関数の宣言（プロトタイプ）は FunctionPrototype として返す。
   */
  declaration(n, global = false) {
    const ctx = this.ctx;
    const ks = kids(n);
    let di = ks.findIndex(k => this.isDeclarator(k));
    // TypeIdentifier だけの宣言（Point p; の p は Identifier。a * b; は TypeIdentifier a の宣言と読まれる）
    if (di < 0) {
      this.baseType(ks.filter(k => k.name !== ';'));
      return null;
    }
    const specs = ks.slice(0, di);
    // 型の名前でない名前で始まる「宣言」は、式の文として読み直す（a * b; を、lezer は a 型の b の宣言と読む）
    const tid = specs.find(k => k.name === 'TypeIdentifier');
    const exprLike = ks.slice(di).every(k => ['PointerDeclarator', 'ReferenceDeclarator', 'InitDeclarator', ',', ';'].includes(k.name))
      && !ks.slice(di).some(k => k.name === 'InitDeclarator' && kids(k)[0].name === 'Identifier');
    // string &r = s;（C++）は宣言（string は型の名前。ADR-025 で見つけた）
    if (!global && tid && !ctx.typedefs.has(text(ctx, tid)) && !(ctx.lang === 'cpp' && (text(ctx, tid) === 'string' || (ctx.usingStd && ['ostream', 'istream'].includes(text(ctx, tid))))) && specs.length === 1 && exprLike) return this.exprStatementFrom(n.from, n.to);
    // 型の名前を隠した変数（len len = 3; のあとの len x = 2;。台帳 XR-070）：名前は変数なので、gcc は次の名前の前に ; を求める
    if (tid && !ctx.typedefs.has(text(ctx, tid)) && ctx.hiddenTypes?.some(h => h.some(([name]) => name === text(ctx, tid)))) {
      throw ctx.syntaxError(`${text(ctx, tid)} は、このブロックでは変数の名前です（同じ名前の型は、ここでは使えません）`, ks[di].from, `expected ';' before '${text(ctx, ks[di]).split(/\W/)[0]}'`);
    }
    const base = this.baseType(specs);
    const isStatic = specs.some(k => text(ctx, k) === 'static');
    const isConstexpr = ctx.lang === 'cpp' && specs.some(k => k.name === 'constexpr');
    const isConst = isConstexpr || specs.some(k => text(ctx, k) === 'const');
    const decls = [];
    for (const d of ks.slice(di).filter(k => k.name !== ',' && k.name !== ';')) {
      if (!this.isDeclarator(d)) throw ctx.syntaxError(`宣言が正しくありません（${text(ctx, d)}）`, d.from, `expected ';' before '${text(ctx, d)}'`);
      // auto [a, b] = p;（構造化束縛の宣言。ADR-035。範囲 for の構造化束縛は ADR-029）
      const sb = ctx.lang === 'cpp' && this.structuredBinding([d]);
      if (sb) { decls.push(this.bindingDeclarator(d, sb, specs, isConst, global || isStatic)); continue; }
      // Tracer t(n);（関数の中）：lezer は関数の宣言と読むが、( ) の中が型でなければ、コンストラクタの引数を付けたオブジェクトの定義（C++）
      if (!global && ctx.lang === 'cpp' && d.name === 'FunctionDeclarator' && kids(d)[0]?.name === 'Identifier') {
        const plist = kids(d).find(k => k.name === 'ParameterList');
        const ps = kids(plist).filter(k => k.name === 'ParameterDeclaration');
        const isType = (p) => kids(p).some(k => ['PrimitiveType', 'SizedTypeSpecifier', 'StructSpecifier'].includes(k.name)
          || (k.name === 'TypeIdentifier' && (ctx.typedefs.has(text(ctx, k)) || text(ctx, k) === 'string')));
        if (ps.length && !ps.every(isType)) {
          const nameNode = kids(d)[0];
          decls.push(ctx.node('VariableDeclarator', d.from, d.to, {
            id: ctx.node('Identifier', nameNode.from, nameNode.to, { name: text(ctx, nameNode) }),
            ctype: base, init: null, isConst, ctorArgs: this.argList(plist), brace: false,
          }));
          continue;
        }
      }
      const r = this.declarator(d, base);
      if (!global && !r.owner && !isFunc(r.type)) this.hideType(r.name);
      // int Counter::count = 0;（static のデータメンバーの定義。ADR-023）：名前 Counter::count の大域の変数
      if (r.owner && !isFunc(r.type)) {
        if (!global) throw ctx.syntaxError(`関数の中では ${r.owner}::${r.name} を定義できません（関数の外に書きます）`, d.from, `qualified-id in declaration before '=' token`);
        r.name = `${r.owner}::${r.name}`;
        r.staticOwner = r.owner;
      }
      if (isFunc(r.type)) {
        decls.push(ctx.node('FunctionPrototype', d.from, d.to, { id: { type: 'Identifier', name: r.name }, ctype: r.type, params: r.params }));
        continue;
      }
      let init = null;
      if (d.name === 'InitDeclarator') {
        const dk = kids(d);
        const toks = ctx.tokens(dk[0].to, d.to);
        // int b[2]{3, 4}・S u{{5, 6}, 7}：配列と、中に { } のある { } は、= { … } と同じく初期化子として読む
        const braceInit = ctx.lang === 'cpp' && toks[0]?.v === '{' && (isArray(r.type) || toks.slice(1).some(t => t.v === '{'));
        if (ctx.lang === 'cpp' && !braceInit && (toks[0]?.v === '(' || toks[0]?.v === '{')) {
          // Counter c("a")・Counter f{1, 2}・int x(3)（コンストラクタの引数・直接の初期化。ADR-009 の追記 5b）
          const argsNode = dk.find(k => k.name === 'ArgumentList' || k.name === 'InitializerList');
          const r0 = r;
          decls.push(ctx.node('VariableDeclarator', d.from, d.to, {
            id: ctx.node('Identifier', r0.nameNode.from, r0.nameNode.to, { name: r0.name }),
            ctype: r0.type, init: null, isConst, ctorArgs: argsNode ? this.argList(argsNode) : [], brace: toks[0].v === '{',
          }));
          if (isConst && decls.at(-1).ctorArgs.length === 1) this.constInt(r0.name, decls.at(-1), decls.at(-1).ctorArgs[0]);   // const int N{5};
          continue;
        }
        if (!braceInit && toks[0]?.v !== '=') throw ctx.syntaxError('初期化の「=」がありません', dk[0].to, "expected '=' before");
        const p = new ExprParser(ctx, braceInit ? toks : toks.slice(1), d.to);
        init = p.parseInitializer();
        if (p.peek()) throw ctx.syntaxError(`「${p.peek().v}」の前に「;」が必要です`, p.peek().from, `expected ',' or ';' before ${quoteTok(p.peek())}`);
        if (braceInit && !isArray(r.type)) {   // 構造体・クラス：コンストラクタの引数（なければフィールドを順に。check.js の classVar）
          decls.push(ctx.node('VariableDeclarator', d.from, d.to, {
            id: ctx.node('Identifier', r.nameNode.from, r.nameNode.to, { name: r.name }),
            ctype: r.type, init: null, isConst, ctorArgs: init.elements, brace: true,
          }));
          continue;
        }
      }
      let type = r.type;
      // 長さを書かない配列は、初期化子から長さを決める（int a[] = {1, 2, 3}・char s[] = "abc"）
      if (init?.initList && (isArray(type) || type?.kind === 'struct')) regroupBraces(ctx, init, type);   // 内側の波かっこの省略（XR-085）
      if (isArray(type) && type.length == null) {
        if (!init) throw ctx.syntaxError(`配列 ${r.name} の長さが分かりません`, d.from, `array size missing in '${r.name}'`);
        const len = init.isString ? init.ctype.length : init.initList ? initListLength(init) : null;
        if (len == null) throw ctx.syntaxError(`配列 ${r.name} の初期化が正しくありません`, d.from, 'invalid initializer');
        type = array(type.of, len);
      }
      decls.push(ctx.node('VariableDeclarator', d.from, d.to, {
        id: ctx.node('Identifier', r.nameNode.from, r.nameNode.to, { name: r.name }),
        ctype: type, init, isConst, ...(r.staticOwner ? { staticOwner: r.staticOwner } : {}), ...(r.selfConst ? { selfConst: true } : {}),
      }));
      if (isConst) this.constInt(r.name, decls.at(-1), init);
      // auto cmp = [](…) { … };：decltype(cmp) をこのラムダ式の型にする（priority_queue・set の比べ方。ADR-037）
      if (init?.type === 'LambdaExpression' && type === T.auto) ctx.lambdaVars.set(r.name, init);
      else ctx.lambdaVars.delete(r.name);
    }
    const vars = decls.filter(x => x.type === 'VariableDeclarator');
    const protos = decls.filter(x => x.type === 'FunctionPrototype');
    if (!vars.length) return protos.length ? { type: 'FunctionPrototypes', prototypes: protos, loc: ctx.pm.loc(n.from) } : null;
    if (protos.length) throw ctx.unsupported('変数と関数をいっしょに宣言すること', n.from, 'declaring variables and functions together');
    return ctx.node('VariableDeclaration', n.from, n.to, { kind: isConst ? 'const' : 'let', declarations: vars, static: isStatic, global, ...(isConstexpr && { constexpr: true }) });
  }

  /**
   * vector<vector<pair<int, int>>> adj = …;（3 段に入れ子の型の宣言）：lezer は式の文と読み違える（vector < … > adj）。
   * 標準ライブラリのテンプレートの名前と < で始まり、型のあとに名前が続く文は、自前の解析器で宣言として読み直す（ADR-035 で見つけた）
   */
  templateDeclStatement(n) {
    const ctx = this.ctx;
    const toks = ctx.tokens(n.from, n.to);
    const k = toks[0]?.v === 'const' ? 1 : 0;
    if (ctx.lang !== 'cpp' || !ctx.usingStd || toks[k]?.t !== 'id' || !TEMPLATES.has(toks[k].v) || toks[k + 1]?.v !== '<' || ctx.typedefs.has(toks[k].v)) return null;
    const semi = toks.at(-1)?.v === ';' ? toks.pop() : null;
    if (!semi) return null;
    const p = new ExprParser(ctx, toks, n.to, semi);
    const isConst = !!k;
    if (isConst) p.next();
    let type;
    try { type = p.parseTypeName({ noArray: true }); } catch { return null; }
    if (p.peek()?.t !== 'id') return null;
    const decls = [];
    for (;;) {
      const nameTk = p.next();
      if (nameTk?.t !== 'id') throw ctx.syntaxError('宣言が正しくありません', nameTk?.from ?? n.to, `expected unqualified-id before ${nameTk ? quoteTok(nameTk) : "';' token"}`);
      const id = ctx.node('Identifier', nameTk.from, nameTk.to, { name: nameTk.v });
      let init = null, ctorArgs, brace = false;
      if (p.at('=')) { p.next(); init = p.parseInitializer(); }
      else if (p.at('(') || p.at('{')) {
        const open = p.next(), close = open.v === '(' ? ')' : '}';
        ctorArgs = [];
        if (!p.at(close)) do ctorArgs.push(p.parseExpr(2)); while (p.at(',') && p.next());
        p.expect(close);
        brace = open.v === '{';
      }
      decls.push(ctx.node('VariableDeclarator', nameTk.from, p.posHere(), { id, ctype: type, init, isConst, ...(ctorArgs ? { ctorArgs, brace } : {}) }));
      if (!p.at(',')) break;
      p.next();
    }
    if (p.peek()) throw ctx.syntaxError(`「${p.peek().v}」の前に「;」が必要です`, p.peek().from, `expected ',' or ';' before ${quoteTok(p.peek())}`);
    return ctx.node('VariableDeclaration', n.from, n.to, { kind: isConst ? 'const' : 'let', declarations: decls, static: false, global: false });
  }

  exprStatementFrom(from, to) {
    const ctx = this.ctx;
    const toks = ctx.tokens(from, to);
    const semi = toks.at(-1)?.v === ';' ? toks.pop() : null;
    if (!semi) throw ctx.syntaxError('文の終わりに「;」がありません', to, `expected ';'`);
    if (!toks.length) return ctx.node('EmptyStatement', from, to);
    const expression = new ExprParser(ctx, toks, to, semi).parseAll();
    return ctx.node('ExpressionStatement', from, to, { expression });
  }

  /** [from, to) の式（空なら null） */
  exprIn(from, to, { allowEmpty = false } = {}) {
    const ctx = this.ctx;
    const toks = ctx.tokens(from, to);
    if (!toks.length) {
      if (allowEmpty) return null;
      throw ctx.syntaxError('式がありません', from, 'expected expression');
    }
    return new ExprParser(ctx, toks, to).parseAll();
  }

  block(n, hide = []) {
    const ctx = this.ctx;
    const body = [];
    // 型と同じ名前の変数（node node = &s;。台帳 XR-070）：そのブロックの終わりまで、名前は変数（型の名前を隠す）
    const hidden = [];
    (ctx.hiddenTypes ??= []).push(hidden);
    for (const name of hide) this.hideType(name);
    const constInts = ctx.constInts;
    ctx.constInts = new Map(constInts);
    const usingStd = ctx.usingStd, localUsingStd = ctx.localUsingStd;   // ブロックの中の using namespace std; は、ブロックの終わりまで（XR-085）
    try {
      for (const k of kids(n)) {
        if (k.name === '{' || k.name === '}') continue;
        const s = this.statement(k, { inList: true });
        if (Array.isArray(s)) body.push(...s);
        else if (s) body.push(s);
      }
    } finally {
      ctx.hiddenTypes.pop();
      ctx.constInts = constInts;
      ctx.usingStd = usingStd;
      ctx.localUsingStd = localUsingStd;
      for (const [name, type] of hidden.reverse()) ctx.typedefs.set(name, type);
    }
    return ctx.node('BlockStatement', n.from, n.to, { body });
  }

  /** 変数・引数の名前が型の名前と同じなら、今のブロックの終わりまで型の名前を隠す */
  hideType(name) {
    const ctx = this.ctx;
    const hidden = ctx.hiddenTypes?.at(-1);
    if (!hidden || !name || !ctx.typedefs.has(name)) return;
    hidden.push([name, ctx.typedefs.get(name)]);
    ctx.typedefs.delete(name);
  }

  statement(n, { inList = false } = {}) {
    const ctx = this.ctx;
    const ks = kids(n);
    const child = (name) => ks.find(k => k.name === name);
    const parenInner = (cc) => {
      const ck = kids(cc);
      return this.exprIn(ck[0].to, ck.at(-1).from);
    };
    switch (n.name) {
      case 'CompoundStatement': return this.block(n);
      case 'Declaration': {
        const d = this.declaration(n);
        if (d?.type === 'FunctionPrototypes') return null;
        return d;
      }
      case 'TypeDefinition': this.typedef(n); return null;
      case 'AliasDeclaration': this.alias(n); return null;
      case 'StructSpecifier': case 'EnumSpecifier': this.baseType([n]); return null;
      // 関数の中の using namespace std;（XR-085）：そのブロックの終わりまで効く。式の名前に印を付けて、静的な検査に伝える（ExprParser.node）
      case 'UsingDeclaration': this.using(n); if (ctx.usingStd) ctx.localUsingStd = true; return null;
      case 'PrimitiveType': case 'SizedTypeSpecifier': return null;   // int;（変数のない宣言。lezer は型の名前だけを置く）
      case 'ExpressionStatement': {
        // 宣言・} の前のラベル（again: int y = 1;・done: }）：lezer が読めないので : を ; に変えて読み直した（diagnoseStatement）。ラベルの印に戻す（ADR-049）
        const colon = n.to - 1;
        if (ctx.labelMasks?.has(colon)) {
          const id = ks[0];
          return ctx.node('LabeledStatement', n.from, n.to, { label: ctx.node('Identifier', id.from, id.to, { name: text(ctx, id) }), body: null });
        }
        return this.templateDeclStatement(n) ?? this.exprStatementFrom(n.from, n.to);
      }
      case 'IfStatement': {
        const test = parenInner(child('ConditionClause'));
        const stmts = ks.filter(k => k.name !== 'if' && k.name !== 'else' && k.name !== 'ConditionClause');
        return ctx.node('IfStatement', n.from, n.to, {
          test, consequent: this.statement(stmts[0]) ?? ctx.node('EmptyStatement', stmts[0].from, stmts[0].to),
          alternate: stmts[1] ? this.statement(stmts[1]) : null,
        });
      }
      case 'WhileStatement': {
        const test = parenInner(child('ConditionClause'));
        const body = ks.find(k => k.name !== 'while' && k.name !== 'ConditionClause');
        return ctx.node('WhileStatement', n.from, n.to, { test, body: this.statement(body) });
      }
      case 'DoStatement': {
        const body = ks.find(k => k.name !== 'do');
        const pe = child('ParenthesizedExpression');
        if (!pe) throw ctx.syntaxError('do … while の条件がありません', n.to, "expected '(' before");
        const pk = kids(pe);
        return ctx.node('DoWhileStatement', n.from, n.to, { body: this.statement(body), test: this.exprIn(pk[0].to, pk.at(-1).from) });
      }
      case 'ForStatement': return this.forStatement(n, ks);
      case 'ForRangeLoop': return this.forRange(n, ks);
      case 'TryStatement': return this.tryStatement(n, ks);
      case 'ThrowStatement': {   // throw 式;・throw;（ADR-009 の追記 5c）
        const kw = ks.find(k => k.name === 'throw');
        const end = ks.find(k => k.name === ';')?.from ?? (text(ctx, n).trimEnd().endsWith(';') ? ctx.src.lastIndexOf(';', n.to) : n.to);
        return ctx.node('ThrowStatement', n.from, n.to, { argument: this.exprIn(kw.to, end, { allowEmpty: true }) });
      }
      case 'SwitchStatement': return this.switchStatement(n, ks);
      case 'BreakStatement': return ctx.node('BreakStatement', n.from, n.to);
      case 'ContinueStatement': return ctx.node('ContinueStatement', n.from, n.to);
      case 'ReturnStatement': {
        const kw = child('return');
        const toks = ctx.tokens(kw.to, n.to);
        const semi = toks.at(-1)?.v === ';' ? toks.pop() : null;
        const argument = toks.length ? new ExprParser(ctx, toks, n.to, semi).parseAll() : null;
        return ctx.node('ReturnStatement', n.from, n.to, { argument });
      }
      case 'GotoStatement': {   // goto 名前;（ADR-049）
        const id = child('StatementIdentifier');
        if (!id) throw ctx.unsupported('計算した飛ぶ先への goto（goto *p;）', n.from, 'computed goto (goto *p)');   // GNU の拡張（★4 案 a）
        return ctx.node('GotoStatement', n.from, n.to, { label: ctx.node('Identifier', id.from, id.to, { name: text(ctx, id) }) });
      }
      case 'LabeledStatement': {
        // 名前: 文（ADR-049）：ラベルだけの印（本体なし）と、続く文に分ける。ブロックの中では 2 つの文として並べ
        // （制御フローのビューで、続く文も 1 行ずつ見える）、if の本体などでは 2 つを { } に入れる
        const id = child('StatementIdentifier');
        const mark = ctx.node('LabeledStatement', n.from, id.to + 1, { label: ctx.node('Identifier', id.from, id.to, { name: text(ctx, id) }), body: null });
        const bodyNode = ks.find(k => k !== id && k.name !== ':');
        const rest = bodyNode ? this.statement(bodyNode, { inList }) : null;
        const list = [mark, ...(Array.isArray(rest) ? rest : rest ? [rest] : [])];
        return inList ? list : ctx.node('BlockStatement', n.from, n.to, { body: list, labelWrap: true });
      }
      case 'CaseStatement': throw ctx.syntaxError('switch の外に case があります', n.from, "case label not within a switch statement");
      case 'FunctionDefinition': {
        // P r{};・int k{};（空の { } で初期化する変数の宣言）：@lezer/cpp は中身が空の関数の定義と読む。読み直す
        const fk = kids(n);
        const ni = fk.findIndex(k => k.name === 'Identifier');
        const body = fk.find(k => k.name === 'CompoundStatement');
        if (ctx.lang === 'cpp' && ni > 0 && !fk.some(k => k.name === 'FunctionDeclarator') && body && !kids(body).some(k => k.name !== '{' && k.name !== '}')) {
          const ctype = this.baseType(fk.slice(0, ni));
          const isConst = fk.slice(0, ni).some(k => text(ctx, k) === 'const' || k.name === 'constexpr');   // const P r{};（ADR-025）
          const decl = ctx.node('VariableDeclarator', fk[ni].from, body.to, {
            id: ctx.node('Identifier', fk[ni].from, fk[ni].to, { name: text(ctx, fk[ni]) }), ctype, init: null, isConst, ctorArgs: [], brace: true,
          });
          return ctx.node('VariableDeclaration', n.from, body.to, { kind: isConst ? 'const' : 'let', declarations: [decl], static: false, global: false });
        }
        const ad = this.arrayBraceDecl(n, false);
        if (ad) return ad;
        // C の関数の中の関数は gcc だけの書き方（gcc は通す。XR-085）：書き間違いではなく、まだ。C++ は本物でも誤り
        if (ctx.lang === 'c' && fk.some(k => k.name === 'FunctionDeclarator')) throw ctx.unsupported('関数の中で関数を定義すること（gcc だけの書き方。関数は、ほかの関数の外に書きます）', n.from, 'defining a function inside a function (a gcc extension)');
        throw ctx.syntaxError('関数の中で関数を定義することはできません', n.from, 'invalid nested function definition');
      }
      case ';': return null;
    }
    if (n.name.startsWith('Preproc')) throw ctx.unsupported('関数の中の前処理の指令', n.from, 'preprocessing directives inside functions');
    // 式の文として読み直す（lezer が宣言など別のものと読んだとき）
    return this.exprStatementFrom(n.from, n.to);
  }

  forStatement(n, ks) {
    const ctx = this.ctx;
    const lp = ks.find(k => k.name === '(');
    const rp = ks.find(k => k.name === ')' && k.from > lp.from);
    const body = ks.find(k => k.from >= rp.to);
    const decl = ks.find(k => k.name === 'Declaration' && k.from > lp.from && k.to <= rp.to);
    let init = null, rest = lp.to;
    if (decl) {
      init = this.declaration(decl);
      rest = decl.to;
    }
    // 残りを ; で区切る（かっこの中の ; はない）
    const toks = ctx.tokens(rest, rp.from);
    const parts = [[]];
    for (const tk of toks) {
      if (tk.v === ';' && tk.t === 'op') parts.push([]);
      else parts[parts.length - 1].push(tk);
    }
    const want = decl ? 2 : 3;
    if (parts.length !== want) throw ctx.syntaxError('for の ( ) の中は「初期化; 条件; 更新」と書きます', lp.from, `expected ';' before ')' token`);
    const ex = (tk) => (tk.length ? new ExprParser(ctx, tk, rp.from).parseAll() : null);
    if (!decl) {
      const e = ex(parts.shift());
      init = e;
    }
    const test = ex(parts[0]);
    const update = ex(parts[1]);
    return ctx.node('ForStatement', n.from, n.to, { init, test, update, body: this.statement(body) ?? ctx.node('EmptyStatement', body.from, body.to) });
  }

  /**
   * 範囲 for（for (int x : a)・for (auto c : s)・for (const auto &x : a)。C++。ADR-009 の追記 5a）。
   * JS の for … of と同じく ForOfStatement（left：変数、varType：変数の型、right：繰り返す配列・文字列）
   */
  forRange(n, ks) {
    const ctx = this.ctx;
    const lp = ks.find(k => k.name === '(');
    const rp = ks.findLast(k => k.name === ')');
    const body = ks.find(k => k.from >= rp.to);
    const inner = ks.filter(k => k.from >= lp.to && k.to <= rp.from);
    const sb = this.structuredBinding(inner);
    if (sb) return this.forRangeBinding(n, ks, inner, sb, rp, body);
    const di = inner.findIndex(k => this.isDeclarator(k) && k.name !== 'TypeIdentifier');
    if (di < 0) throw ctx.syntaxError('範囲 for の変数がありません', lp.to, 'expected unqualified-id');
    const base = this.baseType(inner.slice(0, di));
    const d = this.declarator(inner[di], base);
    const colon = ctx.src.indexOf(':', inner[di].to);
    if (colon < 0 || colon > rp.from) throw ctx.syntaxError('範囲 for には「:」が必要です', inner[di].to, "expected ':' before ')' token");
    return ctx.node('ForOfStatement', n.from, n.to, {
      left: ctx.node('Identifier', d.nameNode.from, d.nameNode.to, { name: d.name }),
      varType: d.type,
      right: this.exprIn(colon + 1, rp.from),
      body: this.statement(body) ?? ctx.node('EmptyStatement', body.from, body.to),
    });
  }

  /** 宣言の並びの中の構造化束縛 [a, b]（auto [a, b]・auto &[a, b]・const auto &[a, b]）。{ node, ref, names } か null */
  structuredBinding(specs) {
    for (const k of specs) {
      if (k.name === 'StructuredBindingDeclarator') return { node: k, ref: false };
      if (k.name === 'ReferenceDeclarator') {
        const s = kids(k).find(x => x.name === 'StructuredBindingDeclarator');
        if (s) return { node: s, ref: true };
      }
      if (k.name === 'InitDeclarator') {
        const r = this.structuredBinding(kids(k));
        if (r) return r;
      }
      if (k.name === 'FunctionDeclarator') {   // auto [a, b](p);（lezer は関数の宣言子と読む。ADR-035）
        const s = kids(k).find(x => x.name === 'StructuredBindingDeclarator');
        if (s) return { node: s, ref: false, paren: true };
      }
    }
    return null;
  }

  /**
   * 構造化束縛の宣言（auto [a, b] = p;・auto &[a, b] = p;・const auto &[a, b] = f();。ADR-035）。
   * VariableDeclarator に名前の並び（bindNames）と受け取り方（bindRef・bindConst）を付ける。id は [a, b] の全体
   */
  bindingDeclarator(d, sb, specs, isConst, outside) {
    const ctx = this.ctx;
    const typeSpecs = specs.filter(k => !['const', 'static'].includes(text(ctx, k)));
    if (typeSpecs.length !== 1 || typeSpecs[0].name !== 'auto') {
      throw ctx.syntaxError('構造化束縛（[ ] で名前を並べる受け取り方）の型は auto で書きます', sb.node.from,
        `structured binding declaration cannot have type '${text(ctx, typeSpecs.at(-1) ?? sb.node)}'`);
    }
    if (outside) throw ctx.unsupported('関数の外・static の構造化束縛の宣言', sb.node.from, 'structured binding declarations outside functions or with static');
    if (sb.paren) throw ctx.unsupported('構造化束縛の宣言の ( ) の初期化（= で書きます）', sb.node.to, 'structured binding declarations initialized with ( ) or { }');
    const names = kids(sb.node).filter(k => k.name === 'Identifier').map(k => ctx.node('Identifier', k.from, k.to, { name: text(ctx, k) }));
    const end = d.name === 'InitDeclarator' ? kids(d)[0].to : sb.node.to;
    const toks = ctx.tokens(end, d.to);
    if (!toks.length || toks[0].v === ';') throw ctx.syntaxError('構造化束縛の宣言には「= 値」が要ります', toks[0]?.from ?? sb.node.to, `expected initializer before ${toks[0] ? quoteTok(toks[0]) : "';' token"}`);
    if (toks[0].v !== '=') throw ctx.unsupported(`構造化束縛の宣言の ${toks[0].v} … ${toks[0].v === '(' ? ')' : '}'} の初期化（= で書きます）`, toks[0].from, 'structured binding declarations initialized with ( ) or { }');
    const p = new ExprParser(ctx, toks.slice(1), d.to);
    const init = p.parseInitializer();
    if (p.peek()) throw ctx.syntaxError(`「${p.peek().v}」の前に「;」が必要です`, p.peek().from, `expected ',' or ';' before ${quoteTok(p.peek())}`);
    return ctx.node('VariableDeclarator', d.from, d.to, {
      id: ctx.node('Identifier', sb.node.from, sb.node.to, { name: text(ctx, sb.node).replace(/\s+/g, ' ') }),
      ctype: T.auto, init, isConst, bindNames: names, bindRef: sb.ref, bindConst: isConst,
    });
  }

  /**
   * 範囲 for の構造化束縛（for (auto &[k, v] : m)。ADR-029）。ForOfStatement の bindNames に名前を並べる。
   * left は [k, v] の全体（各回の LoopBinding の位置）。varType は要素を受け取る形（auto・auto &・const auto &）
   */
  forRangeBinding(n, ks, inner, sb, rp, body) {
    const ctx = this.ctx;
    const specs = inner.filter(k => k.to <= sb.node.from && k.name !== 'ReferenceDeclarator');
    const isConst = specs.some(k => k.name === 'const');
    const typeSpecs = specs.filter(k => k.name !== 'const');
    if (typeSpecs.length !== 1 || typeSpecs[0].name !== 'auto') {
      throw ctx.syntaxError('構造化束縛（[ ] で名前を並べる受け取り方）の型は auto で書きます', sb.node.from,
        `structured binding declaration cannot have type '${text(ctx, typeSpecs.at(-1) ?? sb.node)}'`);
    }
    const names = kids(sb.node).filter(k => k.name === 'Identifier')
      .map(k => ctx.node('Identifier', k.from, k.to, { name: text(ctx, k) }));
    const colon = ctx.src.indexOf(':', sb.node.to);
    if (colon < 0 || colon > rp.from) throw ctx.syntaxError('範囲 for には「:」が必要です', sb.node.to, "expected ':' before ')' token");
    return ctx.node('ForOfStatement', n.from, n.to, {
      left: ctx.node('Identifier', sb.node.from, sb.node.to, { name: text(ctx, sb.node).replace(/\s+/g, ' ') }),
      bindNames: names,
      varType: sb.ref ? ref(T.auto, isConst) : T.auto,
      bindConst: isConst,
      right: this.exprIn(colon + 1, rp.from),
      body: this.statement(body) ?? ctx.node('EmptyStatement', body.from, body.to),
    });
  }

  /** try { … } catch (型 名前) { … } catch (...) { … }（ADR-009 の追記 5c） */
  tryStatement(n, ks) {
    const ctx = this.ctx;
    const block = this.block(ks.find(k => k.name === 'CompoundStatement'));
    const handlers = [];
    for (const c of ks.filter(k => k.name === 'CatchClause')) {
      const ck = kids(c);
      const plist = ck.find(k => k.name === 'ParameterList');
      const body = this.block(ck.find(k => k.name === 'CompoundStatement'));
      const all = text(ctx, plist).replace(/\s+/g, '') === '(...)';   // catch (...)：何でも捕まえる
      const { params, variadic } = all ? { params: [], variadic: true } : this.params(plist);
      const p = params[0] ?? null;
      handlers.push(ctx.node('CatchClause', c.from, c.to, {
        param: variadic ? null : p && { name: p.name, ctype: p.type, loc: p.loc, range: [plist.from + 1, plist.to - 1] },
        all: variadic, body,
      }));
    }
    return ctx.node('TryStatement', n.from, n.to, { block, handlers });
  }

  switchStatement(n, ks) {
    const ctx = this.ctx;
    const cc = ks.find(k => k.name === 'ConditionClause');
    const ck = kids(cc);
    const discriminant = this.exprIn(ck[0].to, ck.at(-1).from);
    const bodyNode = ks.find(k => k.name === 'CompoundStatement');
    const cases = [];
    for (const c of kids(bodyNode)) {
      if (c.name === '{' || c.name === '}') continue;
      if (c.name !== 'CaseStatement') {
        if (!cases.length) throw ctx.unsupported('switch の最初の case より前の文', c.from, 'statements before the first case label');
        const s = this.statement(c, { inList: true });
        if (Array.isArray(s)) cases[cases.length - 1].consequent.push(...s);
        else if (s) cases[cases.length - 1].consequent.push(s);
        continue;
      }
      const cks = kids(c);
      const isDefault = cks[0].name === 'default';
      // ラベルの終わりの : を探す
      const toks = ctx.tokens(cks[0].to, c.to);
      let depth = 0, colon = null;
      for (const tk of toks) {
        if (tk.v === '(' || tk.v === '?') depth++;
        if (tk.v === ')') depth--;
        if (tk.v === ':') { if (depth === 0) { colon = tk; break; } depth--; }
      }
      if (!colon) throw ctx.syntaxError('case のあとに「:」がありません', c.from, "expected ':' before");
      let test = null;
      if (!isDefault) {
        const lt = ctx.tokens(cks[0].to, colon.from);
        test = new ExprParser(ctx, lt, colon.from).parseAll();
        test.constValue = constInt(ctx, test);
      }
      const sc = ctx.node('SwitchCase', c.from, c.to, { test, default: isDefault, consequent: [], head: { loc: ctx.pm.loc(c.from), end: ctx.pm.end(colon.to) } });
      for (const s of cks.filter(k => k.from >= colon.to)) {
        const st = this.statement(s);
        if (st) sc.consequent.push(st);
      }
      cases.push(sc);
    }
    return ctx.node('SwitchStatement', n.from, n.to, { discriminant, cases });
  }
}

/** { … } の初期化子の要素の数（長さを書かない配列の長さ。[i] = の指定があればその最大） */
/**
 * 内側の波かっこを省いた初期化子（struct R r[] = { 1, "M", 2, "D" };・int m[2][2] = {1, 2, 3, 4};。XR-085）を、波かっこを書いた形に直す。
 * 配列・単純な構造体（コンストラクタのないもの）の要素が配列・構造体で、そこに { } でない値が書いてあれば、要る数だけの値を 1 つの { } にまとめる。
 * 構造体の要素は、値が定数（数・文字・文字列・列挙の定数とその計算）のときだけまとめる（構造体の変数を書いた { a, b } と、ここでは見分けられないため）。
 * .名前 =・[番号] = のある並びは変えない
 */
function regroupBraces(ctx, list, type) {
  const plain = (t) => t?.kind === 'struct' && t.fields && !t.union && !t.isUnion && !t.stdPair && !t.mapPair && (!t.cls || isPodLayout(t));
  const aggregate = (t) => (isArray(t) && t.length != null) || plain(t);
  const constant = (e) => e.type === 'Literal' || (e.type === 'Identifier' && ctx.enumConsts.has(e.name))
    || (e.type === 'UnaryExpression' && constant(e.argument)) || (e.type === 'BinaryExpression' && constant(e.left) && constant(e.right));
  const isCharArray = (t) => isArray(t) && (t.of === T.char || t.of === T.uchar || t.of === T.schar);
  /** elems[i] から、型 t の 1 つ分の初期化子を作る：[初期化子, 次の位置] */
  const take = (elems, i, t) => {
    const e = elems[i];
    if (e.initList) return [aggregate(t) || (isArray(t) && t.length == null) ? regroup(e, t) : e, i + 1];
    if (!aggregate(t) || e.designator || (isCharArray(t) && e.isString) || (!isArray(t) && !constant(e))) return [e, i + 1];
    const elements = [];
    const subs = isArray(t) ? Array.from({ length: t.length }, () => t.of) : t.fields.map(f => f.type);
    for (const sub of subs) {
      if (i >= elems.length || elems[i].designator) break;
      const [x, next] = take(elems, i, sub);
      elements.push(x);
      i = next;
    }
    const first = elements[0], last = elements.at(-1);
    return [{ type: 'ArrayExpression', elements, initList: true, elided: true, loc: first.loc, end: last.end, range: [first.range[0], last.range[1]] }, i];
  };
  const regroup = (l, t) => {
    if (!l.initList || l.elements.some(e => e.designator) || !(isArray(t) || plain(t))) return l;
    const subs = isArray(t) ? null : t.fields.map(f => f.type);
    const elements = [];
    for (let i = 0, k = 0; i < l.elements.length; k++) {
      const sub = isArray(t) ? t.of : subs[k];
      if (!sub) { elements.push(...l.elements.slice(i)); break; }   // 多すぎる値は、そのまま（静的な検査が知らせる）
      const [x, next] = take(l.elements, i, sub);
      elements.push(x);
      i = next;
    }
    l.elements = elements;
    return l;
  };
  return regroup(list, type);
}

function initListLength(list) {
  let i = 0, max = 0;
  for (const e of list.elements) {
    if (e.designator?.index != null) i = e.designator.index;
    i += 1;
    max = Math.max(max, i);
  }
  return max;
}

export { typeName, CType, Ctx, ExprParser, quoteTok, TYPE_WORDS };
