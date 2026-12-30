/**
 * check.js — 静的な検査（型を付ける・コンパイルエラーを見つける）
 *
 * すべての関数をたどり、式の各ノードに型（node.ctype）を付ける。評価器はこの型で演算を決める
 * （整数の割り算か小数の割り算か・ポインタの演算の倍率・char の表示など）。C の型は静的に決まるので、
 * 評価器が実行のたびに型を調べなくてよい。
 *
 * Phase 0 で見つけるもの（gcc の文面と対にする）：宣言していない名前・関数の引数の数・代入できない左辺・
 * 構造体でないものの . / ->・ないフィールド・ポインタでないものの *・配列でもポインタでもないものの []。
 * 型の合わない代入など、gcc が警告だけで通すものの扱いは Phase 2 で決める（ADR-004 に当たる）。
 */
import { CCompileError, CSyntaxError, existsMessage } from './errors.js';
import { cMacroHeaders, cppNameHeaders, cTypeHeaders, cValueHeaders, hasStdMember } from './known-names.js';
import { laterSyntaxError } from './later-syntax.js';
import { positionMapper } from './parse.js';
import {
  T, ptr, func, smartType, isSmart, isOwningSmart, closure, isClosure, isBaseOf, isArray, isPointer, isStruct, isInteger, isFloating, isArith, isScalar, isFunc, isVoid,
  promote, usualArith, typeName, gccTypeName, sameType, isStream, streamWrites, streamReads, streamFits, isCharType, isRef, isStringType, isAuto, ref, isVector, vector, isMap, isExc, iterType, isIter, isRandomIter,
  isPair, pairType, hasTparam, needsCopyCall, userCopyCtor, hasValist, isAdapter, isPlainVector, userOrdered,
  isAtomic, isDuration, isSyncType, isThreadType, futureType, scopedLockType,
} from './types.js';
import { formatIssue, defaultPromotion, FORMAT_FUNCS } from './format-spec.js';
import { BUILTIN_SIGS } from './builtins.js';
import { STD_C_FUNCTIONS, STD_CPP_FUNCTIONS } from './std-names.js';

/** 配列 → 先頭の要素へのポインタ、関数 → 関数へのポインタ（値として使うときの型） */
export const decay = (t) => (isArray(t) ? ptr(t.of) : isFunc(t) ? ptr(t) : isAtomic(t) ? t.of : t);   // atomic<int> の値は int（読み出しは load。ADR-048）

const ALLOCATORS = new Set(['malloc', 'calloc', 'realloc']);

/**
 * まだ対応していない標準ライブラリの関数（使ったら「宣言されていません」でなく「まだ対応していません」と知らせる）。
 * 関数へのポインタを受け取るもの（atexit など。qsort・bsearch は Phase 6a で対応）、ファイル（fopen など）、そのほか入門の後半で使うもの
 */
const UNSUPPORTED_LIBRARY = new Set([
  'atexit', 'signal',
  'fopen', 'fclose', 'fprintf', 'fscanf', 'fputs', 'fputc', 'fgetc', 'getc', 'putc', 'fread', 'fwrite', 'fseek', 'ftell', 'rewind', 'feof', 'ferror', 'fflush', 'perror', 'remove', 'rename',
  'sscanf', 'vprintf', 'vsprintf', 'gets', 'ungetc',
  'strtok', 'strtol', 'strtoul', 'strtod', 'strtoll', 'atol', 'atoll', 'strdup', 'strncat', 'strspn', 'strcspn', 'strpbrk', 'strerror', 'memcmp', 'memchr',
  'div', 'ldiv', 'llabs', 'getenv', 'system', 'abort',
  'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'log2', 'exp2', 'cbrt', 'hypot', 'trunc', 'lround', 'fmin', 'fmax',
  'isxdigit', 'ispunct', 'isprint', 'iscntrl', 'isgraph',
  'clock', 'difftime', 'localtime', 'strftime',
  // <pthread.h>・<unistd.h> のうち、段階 3（ADR-048 の追記）でまだ扱わないもの
  'pthread_self', 'pthread_equal', 'pthread_cancel', 'pthread_once', 'pthread_cond_timedwait', 'pthread_attr_init', 'pthread_attr_destroy', 'pthread_attr_setdetachstate',
  'pthread_mutexattr_init', 'pthread_mutexattr_destroy', 'pthread_mutexattr_settype', 'pthread_rwlock_init', 'pthread_rwlock_destroy', 'pthread_rwlock_rdlock',
  'pthread_rwlock_wrlock', 'pthread_rwlock_unlock', 'pthread_barrier_init', 'pthread_barrier_destroy', 'pthread_barrier_wait', 'pthread_spin_init',
  'pthread_spin_lock', 'pthread_spin_unlock', 'pthread_key_create', 'pthread_setspecific', 'pthread_getspecific', 'nanosleep',
  // <stdatomic.h> の memory_order を指定するもの（★13 案 a：扱わない）と比べて入れ替えるもの
  'atomic_load_explicit', 'atomic_store_explicit', 'atomic_exchange_explicit', 'atomic_fetch_add_explicit', 'atomic_fetch_sub_explicit',
  'atomic_compare_exchange_strong', 'atomic_compare_exchange_weak', 'atomic_compare_exchange_strong_explicit', 'atomic_compare_exchange_weak_explicit',
  'memory_order_relaxed', 'memory_order_acquire', 'memory_order_release', 'memory_order_acq_rel', 'memory_order_seq_cst', 'memory_order_consume',
]);

/** 本物の標準ライブラリにある関数の名前（呼んだら「まだ対応していません」。ADR-030） */
const STD_C = new Set(Object.values(STD_C_FUNCTIONS).flat());
const STD_CPP = new Set(STD_CPP_FUNCTIONS);

/** <stdarg.h> のマクロ（C。ADR-031）と、va_list の引数の数（va_arg は型を除いた数） */
const VA_MACROS = { va_start: 2, va_end: 1, va_copy: 2, va_arg: 1 };
/** va_arg に書くと、渡すときの格上げで別の型になる型（gcc が警告し、実行すると止める） */
const VA_PROMOTED = new Set(['char', 'schar', 'short', 'float']);

/** map の要素の型（pair<K, V>。mapType が作る、タグのない構造体） */
const isMapPair = (t) => isStruct(t) && !!t.mapPair;   // map の要素の pair（first は const。自分で書く pair<K, V> は違う。ADR-033）

/** スレッド・時間の型の、g++ の文面の書き方（chrono::milliseconds は {aka …} を付ける。g++ は aka の中の >> を > > と書く。ADR-048） */
/** thread・mutex・lock・condition_variable・future・promise を写そうとしたときの g++ の文面（ADR-048） */
/** g++ の書き方のストリームの型：'std::stringstream' {aka 'std::__cxx11::basic_stringstream<char>'}（ADR-052） */
const gppStreamNames = (t) => (t === T.ostream ? ['std::ostream', 'std::basic_ostream<char>'] : t === T.istream ? ['std::istream', 'std::basic_istream<char>']
  : [`std::${t.name}`, `std::__cxx11::basic_${t.name}<char>`]);
const gppStreamQuoted = (t, amp = '') => { const [n, aka] = gppStreamNames(t); return `'${n}${amp}' {aka '${aka}${amp}'}`; };
/** 文字列のストリームを写そうとしたときの g++ の文面（写すコンストラクタ・代入は消してある） */
const sstreamDeleted = (t, assign = false) => {
  const c = `std::__cxx11::basic_${t.name}<_CharT, _Traits, _Alloc>`;
  return `use of deleted function '${assign ? `${c}& ${c}::operator=` : `${c}::basic_${t.name}`}(const ${c}&) [with _CharT = char; _Traits = std::char_traits<char>; _Alloc = std::allocator<char>]'`;
};
/** 引数のある書式の操作子（<iomanip>。ADR-052）と、g++ の戻り値の型の名前 */
const MANIP_FUNCS = { setw: '_Setw', setprecision: '_Setprecision', setfill: '_Setfill' };
/** 引数のない書式の操作子（<iostream> だけで使える。ADR-052） */
const MANIP_NAMES = new Set(['fixed', 'scientific', 'defaultfloat', 'left', 'right', 'internal', 'hex', 'dec', 'oct', 'boolalpha', 'noboolalpha',
  'showpoint', 'noshowpoint', 'showpos', 'noshowpos', 'showbase', 'noshowbase', 'uppercase', 'nouppercase', 'flush']);
/** ストリームのメソッド（ADR-052）：[引数の数の候補, どのストリームで使えるか] */
const STREAM_METHODS = {
  str: [[0, 1], 'sstream'], eof: [[0], 'any'], fail: [[0], 'any'], good: [[0], 'any'], clear: [[0], 'any'],
  precision: [[0, 1], 'any'], width: [[0, 1], 'any'], fill: [[0, 1], 'any'],
};
/** 本物にはあるが、まだ扱わないストリームのメソッド */
const STREAM_METHODS_LATER = new Set(['setf', 'unsetf', 'flags', 'ignore', 'get', 'peek', 'unget', 'putback', 'getline', 'read', 'write', 'put', 'flush', 'seekg', 'tellg', 'seekp', 'tellp',
  'rdbuf', 'swap', 'rdstate', 'setstate', 'bad', 'exceptions', 'imbue', 'tie', 'sync_with_stdio', 'gcount', 'readsome', 'sync', 'view', 'copyfmt', 'getloc']);

/** まだ扱わない、引数のない操作子（ADR-052 ★1） */
const MANIPS_LATER = new Set(['ws', 'skipws', 'noskipws', 'hexfloat', 'unitbuf', 'nounitbuf', 'ends']);

function syncCopyText(t) {
  if (t.kind === 'future' || t.kind === 'promise') return `use of deleted function 'std::${t.kind}<_Res>::${t.kind}(const std::${t.kind}<_Res>&) [with _Res = ${gppTypeName(t.of)}]'`;
  const g = gppTypeName(t);
  const n = t.kind === 'lock' ? (t.scoped ? 'scoped_lock' : t.guard ? 'lock_guard' : 'unique_lock') : t.kind === 'condvar' ? 'condition_variable' : t.kind;
  return `use of deleted function '${g}::${n}(const ${g}&)'`;
}

function syncQuoted(t) {
  if (isDuration(t) && t.name) return `'std::${t.name}' {aka '${gppTypeName(t).replace(/>>/g, '> >')}'}`;
  return `'${gppTypeName(t)}'`;
}

class Checker {
  /** 式のソースの書き方（エラーの文面。gcc は式をそのまま書く） */
  sourceOf(e) {
    return this.ast.source.slice(e.range[0], e.range[1]).trim();
  }

  constructor(ast) {
    this.ast = ast;
    this.globals = new Map();     // name → { kind: 'var'|'func'|'enum', type, value? }
    this.scopes = [];
    this.fn = null;
    this.nonConstant = new Set();   // const でも、動かすまで値の決まらない変数（constexpr に使えない。ADR-053）
  }

  error(msg, node, gcc) {
    return new CCompileError(msg, node.loc, gcc);
  }

  /** まだ対応していない書き方（CUnsupportedError と同じ扱いの印を付けた誤り） */
  unsupportedError(what, node, whatEn) {
    const err = this.error(`${what} はまだ対応していません`, node, `${whatEn} ${/s$/.test(whatEn) ? 'are' : 'is'} not supported yet`);
    err.unsupported = true;
    return err;
  }

  /** 本物の標準ライブラリにはあるが、まだ対応していない名前（ADR-053） */
  existsButLater(what, node, whatEn, hint) {
    const [ja, en] = existsMessage(what, this.ast.lang, whatEn, hint);
    const err = this.error(ja, node, en);
    err.unsupported = true;
    return err;
  }

  /**
   * 宣言されていない名前が、本物の標準ライブラリの名前か（ADR-053）。C++ は std:: を付けた名前か、using namespace std; があるとき
   * （C のヘッダーの名前は、どちらもなくても使える）。使えるヘッダーを含めていれば { error }、いなければ { header }、標準の名前でなければ null
   */
  libraryName(e) {
    const cpp = this.ast.lang === 'cpp', name = e.name;
    // gcc の組み込みの関数（__builtin_popcountll など）・<string.h> の POSIX の関数（strcasecmp など）：gcc では使える（XR-085）
    if (/^__builtin_\w+$/.test(name)) return { error: this.unsupportedError(`gcc の組み込みの関数（${name}）`, e, `the gcc built-in function '${name}'`) };
    if (POSIX_STRING_LATER.has(name) && ['string.h', 'strings.h', 'cstring'].some(h => this.ast.includes.includes(h))) return { error: this.existsButLater(name, e, `'${name}'`) };
    const inC = cValueHeaders(name) ?? cTypeHeaders(name) ?? cMacroHeaders(name);
    const headers = !cpp ? inC : e.std || this.ast.usingStd || e.usingStd || inC ? cppNameHeaders(name) ?? inC : null;
    if (!headers) return null;
    const what = e.std ? `std::${name}` : name;
    if (headers.some(h => this.ast.includes.includes(h))) return { error: this.existsButLater(what, e, `'${what}'`) };
    // C++ では、C のヘッダーは <time.h> でなく <ctime> を勧める
    return { header: cpp && headers === inC ? headers[0].replace(/^(\w+)\.h$/, (m, h) => (h === 'pthread' || h === 'unistd' ? m : `c${h}`)) : headers[0] };
  }

  /** 標準ライブラリのクラスの、まだ対応していないメンバー関数（ADR-053）。本物にもない名前（v.psuh_back）は has no member named */
  noStdMethod(cls, full, name, e, hint = '') {
    if (hasStdMember(cls, name)) return this.existsButLater(`${cls} の ${name}`, e, `the std::${cls} member function '${name}'`, hint);
    return this.error(`${cls} に ${name} というメンバー関数はありません（${name === 'contains' ? 'あるかどうかは count(キー) で調べます' : 'つづりを確かめてください'}）`, e.callee.property, `${full} has no member named '${name}'`);
  }

  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) return this.scopes[i].get(name);
    // ラムダ式の中：外の関数の変数は、キャプチャしたものだけ（[=]・[&] なら使った変数を自動でキャプチャする。Phase 6b）
    if (this.lambdaCtx) {
      const info = this.captureLookup(this.lambdaCtx, name);
      if (info) return info;
    }
    // メンバー関数の中：フィールド・メンバー関数（this-> を省いた書き方。ADR-009 の追記 5b）
    const owner = this.fn?.owner;
    if (owner) {
      const f = owner.fields.find(x => x.name === name);
      if (f) return { kind: 'field', field: f, type: f.type };
      const sr = this.staticOf(owner, name);   // static のデータメンバー（ADR-023）
      if (sr) return { kind: 'static', ...sr };
      const mo = this.methodOwner(owner, name);
      if (mo) return { kind: 'method', owner: mo, name };
    }
    return this.globals.get(name) ?? null;
  }

  /** ラムダ式の外の変数（ctx：そのラムダ式の検査の状態）。キャプチャしていない局所変数は { kind: 'uncaptured' } */
  captureLookup(ctx, name) {
    let info = null;
    for (let i = ctx.outerScopes.length - 1; i >= 0 && !info; i--) if (ctx.outerScopes[i].has(name)) info = ctx.outerScopes[i].get(name);
    if (!info && ctx.parent) info = this.captureLookup(ctx.parent, name);
    if (!info || info.kind !== 'var') return info;
    if (!ctx.captureDefault) return { kind: 'uncaptured', name };
    return this.addCapture(ctx, name, info, ctx.captureDefault === '&');
  }

  /** キャプチャした変数を、ラムダ式の本体の一番外のスコープに置く（値のキャプチャは書き換えられない） */
  addCapture(ctx, name, info, byRef) {
    const t = isRef(info.type) ? info.type.to : info.type;
    if (!byRef) this.copyUnsupported(t, ctx.node ?? info.node, 'ラムダ式で値としてキャプチャすること');
    const entry = { kind: 'var', type: byRef ? ref(t) : t, capture: { byRef }, outer: info };
    ctx.captureScope.set(name, entry);
    ctx.captured.push({ name, byRef, type: t, info });
    return entry;
  }

  /**
   * ラムダ式（Phase 6b。ADR-010 の追記）。本体は、引数とキャプチャした変数（と大域の名前）だけが見えるスコープで調べる。
   * 戻り値の型を書いていなければ、return の式の型から決める（すべての return で同じ型。return がなければ void）。
   * 型はラムダ式ごとの closure。表示の名前は lambda#N（その関数の中の何番目のラムダ式か）
   */
  lambdaExpr(e) {
    if (e.ctype && isClosure(e.ctype)) return e.ctype;   // 同じ式を 2 度調べる（auto の型・初期化）ときは、同じ型にする
    const outerFn = this.fn;
    // 番号を数える関数（ラムダ式の中のラムダ式は、外の関数で数える。関数の外のラムダ式は、まとめて 1 つ）
    const owner = (outerFn?.lambda ? outerFn.outerFn : outerFn) ?? (this.globalLambdas ??= {});
    if (owner.owner) {
      // メンバー関数の中のラムダ式は、フィールド（this）の見え方が違う
      const err = this.error('メンバー関数の中のラムダ式は、まだ対応していません', e, 'lambdas inside member functions are not supported yet');
      err.unsupported = true;
      throw err;
    }
    owner.lambdaCount = (owner.lambdaCount ?? 0) + 1;
    e.lambdaName = `lambda#${owner.lambdaCount}`;
    e.ownerName = owner.id?.name ?? null;   // g++ の文面（main()::<lambda(int)>）
    const ctx = { node: e, outerScopes: this.scopes, parent: this.lambdaCtx, captureDefault: e.captureDefault, captureScope: new Map(), captured: [] };
    // 書いたキャプチャ（[x]・[&x]）：外の関数の局所変数
    for (const c of e.captures) {
      if (c.init) {   // [m = k + 1]：初期化の式の型の、値のキャプチャ（外の変数ではない）
        if (ctx.captureScope.has(c.name)) throw this.error(`${c.name} を 2 回キャプチャしています`, c, `'${c.name}' can appear only once in a capture list`);
        const t = decay(this.rvalue(c.init));
        ctx.captureScope.set(c.name, { kind: 'var', type: isRef(t) ? t.to : t, capture: { byRef: false } });
        ctx.captured.push({ name: c.name, byRef: false, type: isRef(t) ? t.to : t, init: c.init });
        continue;
      }
      const info = this.lookup(c.name);
      if (!info) throw this.error(`${c.name} が宣言されていません`, c, `'${c.name}' was not declared in this scope`);
      if (info.kind !== 'var' || this.globals.get(c.name) === info) {
        throw this.error(`${c.name} はキャプチャできません（キャプチャするのは関数の中の変数です。大域の変数はそのまま使えます）`, c, `capture of variable '${c.name}' with non-automatic storage duration`);
      }
      if (ctx.captureScope.has(c.name)) throw this.error(`${c.name} を 2 回キャプチャしています`, c, `'${c.name}' can appear only once in a capture list`);
      this.addCapture(ctx, c.name, info, c.byRef);
    }
    const fn = { id: { name: e.lambdaName }, lambda: e, outerFn: owner, returnType: e.returnType, deduceReturn: !e.returnType, params: e.params };
    const saved = { scopes: this.scopes, fn: this.fn, lambdaCtx: this.lambdaCtx, returns: this.returns, labels: this.labels, gotos: this.gotos, blockStack: this.blockStack };
    this.returns = null;
    this.scopes = [ctx.captureScope, new Map()];
    this.fn = fn;
    this.lambdaCtx = ctx;
    try {
      for (const p of e.params) this.declare(p.name, { kind: 'var', type: p.ctype, param: true }, p);
      this.labelledBody(e.body);   // ラムダ式の本体のラベルは、外の関数のラベルと別（ADR-049）
    } finally {
      Object.assign(this, saved);
    }
    if (fn.deduceReturn && !fn.returnType) fn.returnType = T.void;
    e.returnType = fn.returnType;
    e.captured = ctx.captured;
    e.ctype = closure(func(fn.returnType, e.params.map(p => p.ctype)), e);
    return e.ctype;
  }

  /** static のデータメンバー name（自分になければ基底クラスへたどる。ADR-023）：{ sm, owner } か null */
  staticOf(st, name) {
    for (let t = st; t; t = t.base) {
      const sm = t.cls?.statics?.find(x => x.name === name);
      if (sm) return { sm, owner: t };
    }
    return null;
  }

  /** 名前 e を static のデータメンバーにする：大域の変数 Counter::count を指す名前に書き換える（ADR-023） */
  useStatic(e, { sm, owner }) {
    if (!this.accessible(owner, sm.access)) {
      throw this.error(`${owner.tag} の ${sm.name} は ${sm.access} なので、${sm.access === 'private' ? 'クラスの外' : 'クラスとその派生クラスの外'}からは使えません`, e,
        `'${gppTypeName(sm.type)} ${sm.qualified}' is ${sm.access} within this context`);
    }
    sm.used ??= e;
    e.name = sm.qualified;
    delete e.qualifier;
    e.binding = sm.binding;
    e.lvalue = true;
    return sm.type;
  }

  /** メンバー関数 name を持つクラス（自分になければ基底クラスへたどる。コンストラクタ・デストラクタは継がない。Phase 7） */
  methodOwner(st, name) {
    for (let t = st; t; t = t.base) if (t.cls?.ovs?.has(name) && name !== t.tag && !name.startsWith('~')) return t;
    return null;
  }

  /** クラス（と基底クラス）の型変換の演算子（operator int() など。ADR-015）。派生クラスの同じ名前のものを先に */
  conversions(st) {
    return classConversions(st);
  }

  /**
   * クラスの値の式 e を、型変換の演算子で数の型 to にする（ADR-015）：e のノードを operator int() の呼び出しに書き換える
   * （実行は演算子の関数の呼び出しと同じ。式評価のビューには、e の場所に変換した値の行が出る）。
   * mode：'implicit'（初期化・代入・引数・return・演算。explicit の演算子は使わない）・'context'（条件。explicit operator bool も使う）・
   * 'explicit'（キャスト）。to が null なら、変換の先を決めない（演算のオペランド：演算子が 1 つのときだけ）。
   * 使える演算子がなければ false。2 つ以上で決まらなければ g++ と同じ文面で止める
   */
  convertClass(e, to, mode, at, ambiguousEn) {
    const from = decay(e.ctype);
    if (this.ast.lang !== 'cpp' || !isStruct(from) || !from.cls) return false;
    const cands = this.conversions(from).filter(c => mode !== 'implicit' || !c.explicit);
    if (!cands.length) return false;
    // g++ の選び方：返す型から to への変換が「同じ型」「格上げ（bool・char・short → int、float → double）」「そのほか」の順に良い
    const rank = (t) => (to === null ? 2 : sameType(t, to) ? 0 : (to === T.int && isInteger(t) && t.size < 4) || (to === T.double && t === T.float) ? 1 : 2);
    const best = Math.min(...cands.map(c => rank(c.type)));
    const picks = cands.filter(c => rank(c.type) === best);
    if (picks.length > 1) {
      throw this.error(`${typeName(from)} には型変換の演算子が ${picks.length} つあり、どれを使うか決まりません（${picks.map(c => c.name).join('・')}）`, at,
        ambiguousEn ?? `conversion from '${gppTypeName(from)}' to '${gppTypeName(to)}' is ambiguous`);
    }
    const c = picks[0];
    if (!this.accessible(c.owner, c.ov.access)) {
      throw this.error(`${c.owner.tag}::${c.name} は ${c.ov.access} なので、クラスの外からは使えません`, at,
        `'${c.owner.tag}::${c.name}()${c.ov.node?.constMethod ? ' const' : ''}' is ${c.ov.access} within this context`);
    }
    const inner = { ...e };
    for (const k of Object.keys(e)) delete e[k];
    Object.assign(e, {
      type: 'CallExpression', loc: inner.loc, end: inner.end, range: inner.range, callee: inner, arguments: [],
      opCall: { key: c.ov.key ?? c.name, owner: c.owner, obj: inner, args: [] }, conversion: c.name, ctype: c.type,
    });
    return true;
  }

  /**
   * 演算子の関数がないとき、クラスのオペランドを型変換の演算子で数にして、ふつうの演算子にする（m + 1・!m・cout << m・x += m。ADR-015）。
   * 変換したら true（呼んだ側は、オペランドの型を求め直す）
   */
  conversionOperands(e, op, operands, types) {
    if (['()', '[]', '=', '++', '--'].includes(op)) return false;
    const isCls = (t) => isStruct(t) && !!t.cls;
    const assignOp = /^[^=!<>]=$|^(<<|>>)=$/.test(op);
    if (assignOp && isCls(types[0])) return false;   // m += 1 は、m を数にしても入れる場所がない
    const cls = operands.filter((o, i) => isCls(types[i]));
    const mode = op === '!' ? 'context' : 'implicit';
    if (!cls.every(o => this.conversions(decay(o.ctype)).some(c => mode !== 'implicit' || !c.explicit))) return false;
    const opnd = (t) => `'${gppTypeName(t)}'`;
    const en = `ambiguous overload for 'operator${op}' (operand type${operands.length === 1 ? ' is' : 's are'} ${types.map(opnd).join(' and ')})`;
    for (const o of cls) this.convertClass(o, op === '!' ? T.bool : null, mode, e, en);
    return true;
  }

  /**
   * 演算子の多重定義（Phase 7c。ADR-012）：オペランドにクラスのオブジェクトがあれば、operator+ などの関数の呼び出しにする。
   * 左のオペランドのクラスのメンバー関数（オペランドより引数が 1 つ少ない）を先に、なければふつうの関数を探す。
   * クラスのオブジェクトがなければ null（ふつうの演算子）。合う関数がなければ g++ と同じ文面で止める
   */
  operatorCall(e, op, operands, anyType = false) {
    const name = `operator${op}`;
    const types = operands.map(o => decay(o.ctype));
    const isCls = (t) => isStruct(t) && !!t.cls;
    if (!types.some(isCls) && !anyType) return null;
    const tryPick = (args, ovs) => { try { return this.pickOverload(args, ovs, name, e); } catch { return null; } };
    let pick = null, owner = null;
    const mo = isCls(types[0]) ? this.methodOwner(types[0], name) : null;
    if (mo) {
      pick = tryPick(operands.slice(1), mo.cls.ovs.get(name).filter(ov => ov.type.params.length === operands.length - 1));
      if (pick) owner = mo;
    }
    const free = this.globals.get(name);
    if (!pick && free?.kind === 'func') pick = tryPick(operands, (free.overloads ?? []).filter(ov => ov.type.params.length === operands.length));
    // テンプレートの演算子（template <typename T> ostream &operator<<(ostream &, const vector<T> &)。XR-083）：引数の型から実体を作る
    if (!pick && free?.kind === 'template') {
      const fn = this.templateInstance(free.tpl, operands);
      if (fn) pick = { type: fn.ctype, params: fn.params, key: fn.key, node: fn };
    }
    if (!pick && types.some(isCls) && this.conversionOperands(e, op, operands, types)) return null;   // 型変換の演算子で数にする（ADR-015）
    if (!pick) {
      const q = (t) => (t === T.ostream ? "'std::ostream' {aka 'std::basic_ostream<char>'}" : t === T.istream ? "'std::istream' {aka 'std::basic_istream<char>'}" : `'${gppTypeName(t)}'`);
      if (op === '()') {   // 関数オブジェクトの呼び出し（ADR-014）：g++ は呼び出しの型の合うものがない、と書く
        const has = !!(isCls(types[0]) && this.methodOwner(types[0], name));
        const argTypes = operands.slice(1).map(o => gppTypeName(decay(this.rvalue(o))));
        throw this.error(has ? `${typeName(types[0])} の operator() に、この引数（${operands.length - 1} 個）で呼べるものがありません`
          : `${typeName(types[0])} は関数ではないので、呼び出せません（呼び出すには、クラスに operator() を書きます）`, e,
        `no match for call to '(${gppTypeName(types[0])}) (${argTypes.join(', ')})'`);
      }
      const opText = operands.length === 1 ? `${op}${typeName(types[0])}` : `${typeName(types[0])} ${op} ${typeName(types[1])}`;
      const ja = types[0] === T.ostream
        ? `${typeName(types[1])} を cout に書く関数がありません（ostream &operator<<(ostream &os, const ${typeName(types[1])} &v) を書きます）`
        : `${opText} の演算子の関数（${name}）がありません`;
      throw this.error(ja, e, `no match for '${name}' (operand ${operands.length === 1 ? 'type is' : 'types are'} ${types.map(q).join(' and ')})`);
    }
    if (owner && !this.accessible(owner, pick.access)) {
      throw this.error(`${owner.tag}::${name} は ${pick.access} なので、クラスの外からは使えません`, e,
        `'${gppTypeName(pick.type.ret)} ${owner.tag}::${name}(${pick.type.params.map(gppTypeName).join(', ')})${pick.node?.constMethod ? ' const' : ''}' is ${pick.access} within this context`);
    }
    const args = owner ? operands.slice(1) : operands;
    // const のオブジェクト：const でないメンバーの演算子、const でない参照の引数には渡せない（ADR-025）
    const roAt = (o) => o.lvalue && !!this.readOnly(o);
    const constThis = owner && !pick.isConst && roAt(operands[0]);
    const constRef = args.findIndex((a, i) => isRef(pick.type.params[i]) && !pick.type.params[i].isConst && roAt(a));
    if (constThis || constRef >= 0) {
      const bad = constThis ? operands[0] : args[constRef];
      if (constThis && (/^[^=!<>]=$|^(<<|>>)=$|^=$/.test(op) || op === '++' || op === '--')) throw this.discardsError(operands[0], name, e);
      const q = (o, i) => (roAt(o) ? this.constQuoted(o) : types[i] === T.ostream ? "'std::ostream' {aka 'std::basic_ostream<char>'}" : types[i] === T.istream ? "'std::istream' {aka 'std::basic_istream<char>'}" : gppQuoted(types[i]));
      const ja = `${this.sourceOf(bad)} は const のオブジェクトなので、書き換えるかもしれない ${name} には渡せません（const を付けた ${name} なら使えます）`;
      if (op === '()') throw this.error(ja, e, `no match for call to '(${q(operands[0], 0).slice(1, -1)}) (${operands.slice(1).map(o => gppTypeName(decay(o.ctype))).join(', ')})'`);
      const real = op === '++' || op === '--' ? operands.slice(0, 1) : operands;
      throw this.error(ja, e, `no match for '${name}' (operand ${real.length === 1 ? 'type is' : 'types are'} ${real.map(q).join(' and ')})`);
    }
    this.checkArgs(args, pick.type, pick.params, name);   // 演算子の関数には既定値の引数を書けない（C++ の決まり）
    e.opCall = { key: pick.key ?? name, owner, obj: owner ? operands[0] : null, args };
    if ((isStruct(pick.type.ret) && this.needsDtor(pick.type.ret)) || ownsDtor(pick.type.ret)) e.tempDtor = true;
    return this.callResult(e, pick.type.ret);
  }

  /** メンバーを使えるか（private：宣言したクラスの中だけ。protected：そのクラスと派生クラスの中だけ） */
  accessible(owner, access) {
    if (!access || access === 'public') return true;
    // クラスの中のクラスのメンバー関数は、外のクラスの private も使える（C++11。ADR-039）
    for (let here = this.fn?.owner ?? null; here; here = here.enclosing) {
      if (here === owner || (access === 'protected' && isBaseOf(owner, here))) return true;
    }
    return false;
  }

  declare(name, info, node) {
    if (info.kind === 'var') { this.copyUnsupported(isRef(info.type) ? info.type.to : info.type, node); this.dtorContainerUnsupported(info.type, node); }
    const scope = this.scopes.at(-1) ?? this.globals;
    const prev = scope.get(name);
    if (prev && !(prev.kind === 'func' && info.kind === 'func')) {
      throw this.error(`${name} はすでに宣言されています`, node, `redeclaration of '${name}' with no linkage`);
    }
    scope.set(name, info);
  }

  run() {
    for (const [name, value] of this.ast.enumConsts) this.globals.set(name, { kind: 'enum', type: T.int, value });
    // 関数は、定義より前で使ってよい（プロトタイプがなくても）。Phase 2 で、宣言の前の呼び出しの扱いを gcc に合わせる
    for (const item of this.ast.body) {
      if (item.type === 'FunctionTemplate') {
        // 関数テンプレート（ADR-018）：呼び出しごとに型引数を決めて実体を作る（call → templateCall）
        if (this.globals.has(item.name)) throw this.unsupportedError(`関数テンプレートと同じ名前（${item.name}）の関数・変数`, item, 'overloading a function template with another declaration');
        this.globals.set(item.name, { kind: 'template', tpl: item.template, node: item });
        continue;
      }
      if (this.ast.lang === 'cpp') {
        // C++：同じ名前の関数を、引数の型を変えて何度も宣言・定義できる（多重定義。ADR-009 の追記 5a）
        if (item.type === 'FunctionPrototypes') for (const pr of item.prototypes) this.addOverload(pr, false);
        if (item.type === 'FunctionDeclaration' && !item.owner) this.addOverload(item, true);
        continue;
      }
      if (item.type === 'FunctionPrototypes') {
        for (const pr of item.prototypes) if (!this.globals.has(pr.id.name)) this.globals.set(pr.id.name, { kind: 'func', type: pr.ctype, defined: false, params: pr.params });
      }
      if (item.type === 'FunctionDeclaration') {
        if (this.globals.get(item.id.name)?.defined) throw this.error(`関数 ${item.id.name} の定義が 2 つあります`, item, `redefinition of '${item.id.name}'`);
        this.globals.set(item.id.name, { kind: 'func', type: item.ctype, defined: true, node: item });
      }
    }
    if (this.ast.lang === 'cpp') this.registerMethods();
    if (this.ast.lang === 'cpp') this.memberInits();
    // 多重定義した関数は、引数の型を含めた鍵で区別する（実行の関数の表・呼び出し）。1 つだけなら名前のまま
    for (const info of this.globals.values()) {
      if (info.kind !== 'func' || !info.overloads) continue;
      for (const ov of info.overloads) {
        ov.key = info.overloads.length > 1 ? `${ov.node.id.name}(${ov.type.params.map(p => typeName(p)).join(', ')})` : ov.node.id.name;
        for (const n of ov.nodes) n.key = ov.key;
      }
    }
    for (const item of this.ast.body) {
      if (item.type === 'FunctionDeclaration') { if (!item.bodyChecked) this.functionDef(item); }   // auto の戻り値の関数は、呼び出しで先に調べたことがある（ADR-039）
      else if (item.type === 'VariableDeclaration') this.varDecl(item);
    }
    // static のデータメンバーを使ったのに、クラスの外の定義（int Counter::count = 0;）がない：g++ のリンクのエラー（ADR-023）
    for (const st of this.ast.structs.values()) {
      const sm = st.cls?.statics?.find(x => x.used && !x.defined);
      if (sm) throw this.error(`static のメンバー ${sm.qualified} の定義がありません（クラスの外に ${typeName(sm.type)} ${sm.qualified} = 0; のように書きます）`, sm.used, `undefined reference to \`${sm.qualified}'`);
    }
    const main = this.globals.get('main');
    if (!main?.defined) {
      throw new CCompileError('main 関数がありません（プログラムは main から始まります）', { line: 1, column: 1 }, "undefined reference to `main'");
    }
    // void main：gcc は -Wall で警告（-Wmain）。終了コードが決まらないので止める（ADR-004 の追記）
    if (main.type.ret !== T.int) throw this.error('main 関数は int を返す関数にします（int main(void) と書き、終わりに return 0; を書きます）', main.node, "return type of 'main' is not 'int'");
  }

  /**
   * クラスのメンバー関数・コンストラクタ・デストラクタを、クラスごとの表（cls.ovs：名前 → 多重定義の組）に入れる（ADR-009 の追記 5b）。
   * 鍵は Counter::add（同じ名前が 2 つ以上なら Counter::add(int)）
   */
  registerMethods() {
    for (const st of this.ast.structs.values()) {
      const cls = st.cls;
      if (!cls) continue;
      cls.ovs = new Map();
      const add = (name, type, params, node, defined, flags = {}) => {
        if (!cls.ovs.has(name)) cls.ovs.set(name, []);
        const list = cls.ovs.get(name);
        const same = list.find(ov => ov.type.params.length === type.params.length && ov.type.params.every((p, i) => sameType(p, type.params[i])));
        if (same && !!same.isConst !== !!flags.constMethod) {
          // int get() と int get() const の多重定義（const のオブジェクトには const の方を選ぶ）は、まだ（ADR-025）
          throw this.unsupportedError(`const の有無だけが違うメンバー関数の多重定義（${cls.name}::${name}）`, node ?? flags, 'overloading member functions on const');
        }
        if (same) {
          if (defined && same.defined) throw this.error(`メンバー関数 ${cls.name}::${name} の定義が 2 つあります`, node, `redefinition of '${gppTypeName(type.ret)} ${cls.name}::${name}(${type.params.map(gppTypeName).join(', ')})'`);
          if (defined) {   // クラスの中の宣言に書いた既定値は、クラスの外の定義にも効く
            (same.params ?? []).forEach((q, i) => { if (q.defaultArg && params?.[i] && !params[i].defaultArg) params[i].defaultArg = q.defaultArg; });
            same.defined = true; same.node = node; same.params = params;
          }
          same.virtual ||= !!flags.virtual; same.pure ||= !!flags.pure; same.override ||= !!flags.override; same.isStatic ||= !!flags.isStatic;
          if (node) same.nodes.push(node);
          return;
        }
        // アクセス指定は宣言ごと（public: void s(int) と private: void s(int, int) は別。名前ごとの表では後のものが勝つ。XR-083）
        list.push({ type, params, node, nodes: node ? [node] : [], defined, access: flags.access ?? cls.access.get(name) ?? 'public', virtual: !!flags.virtual, pure: !!flags.pure, override: !!flags.override, isStatic: !!flags.isStatic, isConst: !!flags.constMethod });
      };
      // static のデータメンバー（ADR-023）：大域の変数 Counter::count の束縛（メンバー関数の本体は、クラスの外の定義より先に検査する）
      for (const sm of cls.statics ?? []) sm.binding = { kind: 'var', type: sm.type, name: sm.qualified, loc: sm.loc, local: false, isStatic: false, isConst: sm.isConst, staticMember: sm };
      for (const p of cls.protos) add(p.name, p.ctype, p.params, null, false, p);
      for (const m of cls.methods) add(m.methodName, m.ctype, m.params, m, true, m);
      for (const [name, list] of cls.ovs) {
        for (const ov of list) {
          ov.key = list.length > 1 ? `${cls.name}::${name}(${ov.type.params.map(p => typeName(p)).join(', ')})` : `${cls.name}::${name}`;
          for (const n of ov.nodes) n.key = ov.key;
        }
      }
    }
    // 仮想関数の表（Phase 7）：関数の形（名前と引数の型）→ 呼ぶ関数の鍵。基底クラスの表を受け継ぎ、上書きした所を差し替える。
    // 基底クラスは派生クラスより先に定義されている（定義の順に作る）
    for (const st of this.ast.structs.values()) {
      if (!st.cls) continue;
      const vt = new Map(st.base?.vtable ?? []);
      const pure = new Set(st.base?.pureSigs ?? []);
      for (const [name, list] of st.cls.ovs) {
        if (name === st.tag) continue;
        for (const ov of list) {
          const sig = name.startsWith('~') ? '~' : vsig(name, ov.type);
          const inherited = vt.has(sig);
          if (ov.override && !inherited) {
            const at = ov.node ?? st.cls.protos.find(p => p.name === name) ?? { loc: null };
            throw this.error(`${st.tag}::${name} に override と書きましたが、基底クラスに同じ形の仮想関数がありません`, at,
              `'${gppTypeName(ov.type.ret)} ${st.tag}::${name}(${ov.type.params.map(gppTypeName).join(', ')})' marked 'override', but does not override`);
          }
          if (!ov.virtual && !inherited) continue;
          ov.virtual = true;
          vt.set(sig, ov.key);
          if (ov.pure) pure.add(sig); else pure.delete(sig);
        }
      }
      st.vtable = vt;
      st.pureSigs = pure;
      st.abstract = pure.size > 0;
      st.virtualDtor = vt.has('~');
    }
  }

  /**
   * メンバーの初期値（int v = 1;・Tag t{"x"};）：フィールドの型に入れられるか（クラスの型ならコンストラクタを選ぶ）。
   * 初期値の式はクラスの外の名前だけを使える（ほかのメンバーを使う書き方はまだ）
   */
  memberInits() {
    for (const st of this.ast.structs.values()) {
      if (!st.cls) continue;
      for (const f of st.fields) if ((f.owner ?? st) === st && f.loc) { this.copyUnsupported(f.type, f); this.dtorContainerUnsupported(f.type, f); }   // vector<C> のフィールド（ADR-020・ADR-047）
      for (const f of st.fields) {   // C items[2] のフィールド：引数のないコンストラクタで作る（ADR-021）
        if ((f.owner ?? st) !== st || !isArray(f.type)) continue;
        let et = f.type;
        while (isArray(et)) et = et.of;
        if (f.defaultInit && isStruct(et) && et.cls) throw this.unsupportedError(`クラスの配列のフィールドの初期値（${f.name} = { … }。コンストラクタの本体で値を入れます）`, f.loc ? f : st, 'default member initializers for arrays of class objects');
        const ctors = isStruct(et) ? this.ctorsOf(et) : null;
        if (ctors && !ctors.some(o => (o.params ?? []).every(q => q.defaultArg))) {
          throw this.error(`${et.tag} には引数のないコンストラクタがないので、フィールド ${f.name} の配列の要素を作れません`, f.loc ? f : st, `no matching function for call to '${et.tag}::${et.tag}()'`);
        }
      }
      for (const f of st.fields) {
        const di = f.defaultInit;
        if (!di || (f.owner ?? st) !== st) continue;
        if (isVector(f.type) || isMap(f.type)) {
          const err = this.error(`vector・map のメンバーの初期値は、まだ対応していません（コンストラクタで初期化します）`, di, 'default member initializers for containers are not supported yet');
          err.unsupported = true;
          throw err;
        }
        if (isStruct(f.type) && f.type.cls) {
          // Tag tag = Tag("t");：作る式で初期化するときは、その引数でフィールドを直接作る（一時的なオブジェクトを写さない。C++17）
          if (di.args.some(a => a.initList)) throw this.unsupportedError(`コンストラクタの引数に { … } を書くこと（${f.name}。引数の型の名前を付けて書きます）`, di, 'braced initializer lists as constructor arguments');
          const a = di.args[0];
          if (di.args.length === 1 && a.type === 'ConstructExpression' && a.ctype === f.type) di.args = a.args;
          di.ctor = this.resolveCtor(f.type, di.args, di);
          continue;
        }
        if (isArray(f.type)) {
          // int nums[3] = {1, 2, 3};：数の 1 次元の配列を { } で初期化する（書かなかった要素は 0）
          const et = f.type.of;
          if (!di.brace || isArray(et) || isStruct(et) || isStringType(et)) {
            throw this.unsupportedError(`配列のフィールドの初期値（${f.name}。数の 1 次元の配列を { } で初期化するものだけに対応しています）`, di, 'this default member initializer for an array');
          }
          if (di.args.length > f.type.length) throw this.error(`フィールド ${f.name} の配列の要素は ${f.type.length} 個なのに、初期値が ${di.args.length} 個あります`, di, `too many initializers for '${gppTypeName(f.type)}'`);
          for (const a of di.args) { this.rvalue(a); this.convertible(a, et, a, 'init'); }
          di.arrayInit = true;
          continue;
        }
        if (di.args.length > 1) throw this.error(`フィールド ${f.name} の初期値は 1 つです`, di, `too many initializers for '${gppTypeName(f.type)}'`);
        if (di.args.length === 1) { this.rvalue(di.args[0]); this.convertible(di.args[0], f.type, di.args[0], 'init'); }
      }
    }
  }

  /** クラスのコンストラクタの組（なければ null） */
  ctorsOf(st) {
    return st?.cls?.ovs?.get(st.tag) ?? null;
  }

  /** 値で写す式：書いた写すコンストラクタを呼ぶ印（ADR-020）。作る式・関数の結果（一時的な値）は写さない（C++17） */
  markCopy(e, t) {
    if (isStruct(t) && e.lvalue) this.smartFieldCopy(t, e);   // unique_ptr のフィールドのあるクラスは写せない（ADR-046）
    if (isStruct(t) && e.lvalue && needsCopyCall(t)) e.copyCtor = true;
  }

  /** 写すコンストラクタを書いたクラスを、まだ写せない所で写す（ADR-020）。where がなければ vector・map の要素 */
  /**
   * デストラクタを呼ぶ値を、要素を壊す順を見せられないコンテナ（map・unordered_map の値、set・priority_queue など）に
   * 入れる（ADR-047）。vector・deque・queue・stack は、本物と同じ順に壊す
   */
  dtorContainerUnsupported(t, at) {
    const bad = (x) => {
      if (isRef(x)) return null;
      if (isArray(x)) return bad(x.of);
      if (isMap(x)) return (classDtor(x.val) || ownsDtor(x.val) || classDtor(x.key)) ? x : (bad(x.key) ?? bad(x.val));
      if (isVector(x)) return x.adapter && x.adapter !== 'queue' && x.adapter !== 'stack' && (classDtor(x.of) || ownsDtor(x.of)) ? x : bad(x.of);
      return null;
    };
    const c = bad(t);
    if (!c) return;
    const name = isMap(c) ? (c.unordered ? 'unordered_map' : 'map') : c.adapter === 'set' ? (c.unordered ? 'unordered_set' : c.multi ? 'multiset' : 'set') : c.adapter;
    const et = isMap(c) ? (classDtor(c.key) ? c.key : c.val) : c.of;
    throw this.unsupportedError(`デストラクタを呼ぶ値（${typeName(et)}）を ${name} に入れること（vector・deque なら、本物と同じ順にデストラクタを呼びます）`, at,
      `std::${name} of '${gppTypeName(et)}' that needs a destructor call`);
  }

  copyUnsupported(t, at, where = null) {
    const inner = (x) => isVector(x) ? inner(x.of) : isMap(x) ? (inner(x.key) ?? inner(x.val)) : isArray(x) ? inner(x.of) : isStruct(x) && needsCopyCall(x) ? x : null;
    const st = where ? (isStruct(t) && needsCopyCall(t) ? t : null) : (isVector(t) || isMap(t)) ? inner(t) : null;
    if (st) throw this.unsupportedError(`写すコンストラクタのあるクラス（${typeName(st)}）を${where ?? ' vector・map の要素にすること'}`, at, 'copying a class with a user-declared copy constructor here');
  }

  /** デストラクタを呼ぶ必要があるか（クラスかフィールドのクラスにデストラクタがある） */
  needsDtor(st) {
    return classDtor(st);   // C items[2] のフィールド（ADR-021）・vector<C> のフィールド（ADR-047）も
  }

  /**
   * コンストラクタを選ぶ（ADR-009 の追記 5b）。コンストラクタのないクラスは null（フィールドはそのまま。{ … } なら集成体の初期化）。
   * 合うものがなければ g++ と同じ文面で止める
   */
  resolveCtor(st, args, at) {
    const ctors = this.ctorsOf(st);
    if (!ctors) {
      if (args.length) throw this.error(`${st.tag} にはコンストラクタがありません`, at, `no matching function for call to '${st.tag}::${st.tag}(${args.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
      return null;
    }
    const ov = this.pickOverload(args, ctors, `${st.tag}::${st.tag}`, at);
    at.defaultArgs = this.checkArgs(args, ov.type, ov.params, `${st.tag}::${st.tag}`);
    return ov.key;
  }

  /**
   * 引数を調べる（参照の引数・変換・既定値）。省いた引数の既定値の式を返す（実行が評価する）
   * @param {object[]} params 引数の宣言（defaultArg を持つ）
   */
  checkArgs(args, ft, params, fname) {
    const n = args.length, np = ft.params.length;
    const required = params ? params.filter(p => !p.defaultArg).length : np;
    if (n < required || (n > np && !ft.variadic)) {
      // g++ は関数の型を付けて書く（too few arguments to function 'int power(int, int)'）
      throw this.error(`関数 ${fname} の引数の数が合いません（${np} 個のところに ${n} 個）`, this.callAt ?? args[0],
        `too ${n < required ? 'few' : 'many'} arguments to function '${gppTypeName(ft.ret)} ${fname}(${ft.params.map(gppTypeName).join(', ')})'`);
    }
    args.forEach((a, i) => {
      if (i < np) this.braceExpr(a, ft.params[i]);   // f({1, 2})（ADR-033）
      if (i < np && isRef(ft.params[i])) { if (a.ctype === undefined) this.expr(a); a.refBind = this.bindRef(a, ft.params[i], a); return; }
      this.rvalue(a);
      if (isArray(a.ctype) && !a.isString) a.showDecayed = true;
      if (i < np) this.convertible(a, ft.params[i], a, 'arg', { index: i + 1, fn: fname }, params?.[i] ? !!params[i].isConst : undefined);
      if (i < np && (isStruct(ft.params[i]) || ownsDtor(ft.params[i])) && ['ConstructExpression', 'CallExpression'].includes(a.type)) a.prvalueConsumed = true;
      if (i < np) this.markCopy(a, ft.params[i]);
    });
    const defaults = params ? params.slice(n).map(p => p.defaultArg) : [];
    for (const [k, d] of defaults.entries()) {
      if (!d || d.ctype !== undefined) continue;
      // 参照の引数の既定値（std::ostream& o = std::cout・const std::string& d = D。XR-083）：渡した引数と同じに、場所に結び付ける
      if (isRef(ft.params[n + k])) { this.expr(d); d.refBind = this.bindRef(d, ft.params[n + k], d); continue; }
      this.rvalue(d);
      this.convertible(d, ft.params[n + k], d, 'arg', { index: n + k + 1, fn: fname });
    }
    return defaults;
  }

  /**
   * 多重定義の組から、引数に合うものを選ぶ（resolveOverload の中身。既定値のある引数は省ける）
   * @param {{type, params}[]} ovs
   */
  pickOverload(args, ovs, name, at) {
    if (args.some(a => a.initList) && ovs.length > 1) throw this.unsupportedError(`多重定義した関数 ${name} の引数に { … } を書くこと（型の名前を付けて書きます）`, args.find(a => a.initList), 'braced initializer lists as arguments of overloaded functions');
    if (args.some(a => a.initList)) {   // 候補が 1 つ：{ … } はその引数の型で作る（ADR-033）
      args.forEach((a, i) => { if (a.initList && i < ovs[0].type.params.length) this.braceExpr(a, ovs[0].type.params[i]); });
    }
    for (const a of args) if (a.ctype === undefined) this.expr(a);
    const argText = args.map(a => (a.isString ? 'const char*' : a.lvalue && !isArray(a.ctype) ? `${gppTypeName(a.ctype)}&` : gppTypeName(decay(a.ctype)))).join(', ');
    const viable = [];
    for (const ov of ovs) {
      const ps = ov.type.params;
      const required = ov.params ? ov.params.filter(p => !p.defaultArg).length : ps.length;
      if (args.length < required || args.length > ps.length) continue;
      const ranks = args.map((a, i) => convRank(a, ps[i]));
      if (ranks.every(r => r < Infinity)) viable.push({ ov, ranks });
    }
    if (!viable.length) {
      throw this.error(`関数 ${name} に、引数（${argText}）に合うものがありません`, at, `no matching function for call to '${name}(${argText})'`);
    }
    if (ovs.length === 1) return this.deduced(viable[0].ov, at);
    const better = (x, y) => x.ranks.every((r, i) => r <= y.ranks[i]) && x.ranks.some((r, i) => r < y.ranks[i]);
    const best = viable.filter(x => viable.every(y => y === x || better(x, y)));
    const bad = best.length === 1 ? best[0].ranks.findIndex(r => r === 3) : -1;
    if (bad >= 0) {
      const a = args[bad], p = best[0].ov.type.params[bad];
      const from = a.isString ? 'const char*' : gppTypeName(decay(a.ctype));
      throw this.error(`${from} の値は ${typeName(p)} に変換できません（関数 ${name} の ${bad + 1} 番目の引数）`, a, `invalid conversion from '${from}' to '${gppTypeName(p)}' [-fpermissive]`);
    }
    if (best.length !== 1) {
      throw this.error(`関数 ${name} の呼び出しで、どの ${name} を呼ぶか決まりません（引数の型を合わせます）`, at, `call of overloaded '${name}(${argText})' is ambiguous`);
    }
    return this.deduced(best[0].ov, at);
  }

  /**
   * auto の戻り値の関数（auto begin() { return v.begin(); }。ADR-039）：呼び出しを調べる所で戻り値の型がまだ決まっていなければ、
   * 先に本体を調べて return から決める（メンバー関数は、クラスの中のどこから呼んでもよい。g++ と同じ）。
   * 本体のない宣言・自分の本体の中から呼ぶ（return より前の再帰）は、g++ と同じく決まる前の使用
   */
  deduced(ov, at) {
    if (!autoRet(ov.type.ret)) return ov;
    const node = ov.node;
    const sig = () => `${typeName(ov.type.ret)} ${node?.owner ? `${node.owner.tag}::` : ''}${node?.methodName ?? node?.id?.name}(${ov.type.params.map(gppTypeName).join(', ')})`;
    if (node?.deducing && node.autoDeduced) { ov.type = node.ctype; return ov; }   // 最初の return で決まった後の再帰（g++ も通す）
    // 本体のない宣言・本体より前の呼び出し・決まる前の再帰：g++ は、本体を読む前に戻り値の型を使った、と言う
    if (!node || !ov.defined || node.deducing || (at?.range && node.range && at.range[0] < node.range[0])) {
      throw this.error(`${node?.methodName ?? node?.id?.name} の戻り値の型（auto）が、まだ決まっていません（使う前に、return のある本体を書きます）`, at, `use of '${sig()}' before deduction of 'auto'`);
    }
    const saved = { fn: this.fn, scopes: this.scopes, returns: this.returns, lambdaCtx: this.lambdaCtx, callAt: this.callAt };
    this.scopes = []; this.lambdaCtx = null; this.callAt = null;
    node.deducing = true;
    try { this.functionDef(node); } finally { node.deducing = false; Object.assign(this, saved); }
    node.bodyChecked = true;
    ov.type = node.ctype;
    return ov;
  }

  /** auto の戻り値の関数の return（ADR-039）：最初の return で型を決め、あとの return は同じ型でなければ g++ と同じく誤り */
  deduceReturn(s) {
    const fn = this.fn;
    const t = s.argument ? this.rvalue(s.argument) : T.void;
    const byRef = isRef(fn.autoReturn);
    let d = isIter(t) ? iterType(t.cont, t.isConst) : decay(t);   // auto は名前を落とす（g++ の文面。ADR-038）
    if (byRef) d = ref(t, fn.autoReturn.isConst);
    if (fn.autoDeduced && !sameType(fn.returnType, d)) {
      throw this.error(`関数 ${fn.id.name} の return の型が、${typeName(fn.returnType)} と ${typeName(d)} で違います（auto の戻り値は、すべての return で同じ型にします）`, s,
        `inconsistent deduction for auto return type: '${gppTypeName(fn.returnType)}' and then '${gppTypeName(d)}'`);
    }
    if (!fn.autoDeduced) this.setReturnType(fn, d);
    fn.autoDeduced = true;
  }

  /** 関数の戻り値の型を決める（auto の戻り値。ADR-039）。関数の型は共有されているので、新しく作る */
  setReturnType(fn, ret) {
    fn.returnType = ret;
    const t = func(ret, fn.ctype.params, fn.ctype.variadic);
    fn.ctype = t;
  }

  /** 関数テンプレート tpl を、引数の式（検査済み）の型から実体にする。型引数が決まらなければ null（テンプレートの演算子の呼び出し。XR-083） */
  templateInstance(tpl, args) {
    if (args.length !== tpl.params.length) return null;
    const b = new Map();
    for (const [i, a] of args.entries()) {
      const P = tpl.params[i];
      if (!hasTparam(P)) continue;
      const A = isRef(a.ctype) ? a.ctype.to : a.ctype;
      if (isRef(P) ? deduce(P.to, A, b) : deduce(P, decay(A), b)) return null;
    }
    if (tpl.tparams.some(t => !b.has(t))) return null;
    const { fn, fresh } = tpl.instantiate(tpl.tparams.map(t => b.get(t)));
    if (fresh) this.ast.body.push(fn);   // run() の関数の検査がこのあと検査する
    return fn;
  }

  /**
   * 関数テンプレートの呼び出し（ADR-018。台帳 XR-025）：書いた型引数（maxOf<double>(…)）と、引数の型からの推論で型引数を決め、
   * 実体（maxOf<int>）を作って呼ぶ。実体は本体の関数の並びの後ろに足し、run() の関数の検査がそのまま検査する（本物の実体化と同じく、
   * 本体の誤りは実体ごとに見つかる）。決まらないときは g++ と同じく no matching function for call to …
   */
  templateCall(e, tpl) {
    const name = tpl.name;
    for (const a of e.arguments) if (a.ctype === undefined) this.expr(a);
    const argText = e.arguments.map(a => (a.isString ? 'const char*' : gppTypeName(decay(a.ctype)))).join(', ');
    const explicit = e.callee.templateArgs ?? [];
    const written = explicit.length ? `${name}<${explicit.map(gppTypeName).join(', ')}>` : name;   // g++ は書いた型引数も付ける
    const noMatch = (ja) => this.error(ja, e, `no matching function for call to '${written}(${argText})'`);
    if (explicit.length > tpl.tparams.length) throw noMatch(`関数テンプレート ${name} の < > の中の型が多すぎます（型パラメータは ${tpl.tparams.join(', ')} の ${tpl.tparams.length} つ）`);
    const b = new Map(explicit.map((t, i) => [tpl.tparams[i], t]));
    const n = e.arguments.length, np = tpl.params.length, required = tpl.paramInfo.filter(p => !p.defaultArg).length;
    if (n < required || n > np) throw noMatch(`関数テンプレート ${name} の引数の数が合いません（${np} 個のところに ${n} 個）`);
    for (const [i, a] of e.arguments.entries()) {
      const P = tpl.params[i];
      if (!hasTparam(P)) continue;
      const A = isRef(a.ctype) ? a.ctype.to : a.ctype;
      const fixed = new Set(tpl.tparams.slice(0, explicit.length));   // < > に書いた型パラメータは推論しない（引数を変換する）
      const r = isRef(P) ? deduce(P.to, A, b, fixed) : deduce(P, decay(A), b, fixed);
      if (r?.conflict) {
        throw noMatch(`関数テンプレート ${name} の ${r.conflict} が 1 つに決まりません（${typeName(r.a)} と ${typeName(r.b)}）。引数の型をそろえるか、${name}<${typeName(r.a)}>(…) のように < > の中に型を書きます`);
      }
      if (r) throw noMatch(`${i + 1} 番目の引数の型 ${typeName(decay(A))} が、関数テンプレート ${name} の引数の形 ${typeName(P)} に合いません`);
    }
    const missing = tpl.tparams.find(t => !b.has(t));
    if (missing) throw noMatch(`関数テンプレート ${name} の型パラメータ ${missing} が引数から決まりません（${name}<int>(…) のように < > の中に型を書きます）`);
    const { fn, fresh } = tpl.instantiate(tpl.tparams.map(t => b.get(t)));
    if (fresh) this.ast.body.push(fn);   // run() の関数の検査がこのあと検査する（for … of は足した要素もたどる）
    e.callee.fnKey = fn.key;
    e.callee.funcName = fn.key;
    e.callee.ctype = fn.ctype;
    e.callee.template = fn.template;
    this.callAt = e;
    e.defaultArgs = this.checkArgs(e.arguments, fn.ctype, fn.params, fn.key);
    this.callAt = null;
    if ((isStruct(fn.ctype.ret) && this.needsDtor(fn.ctype.ret)) || ownsDtor(fn.ctype.ret)) e.tempDtor = true;
    return this.callResult(e, fn.ctype.ret);
  }

  /** メンバー関数の呼び出し（obj.f()・p->f()・メンバー関数の中の f()。ADR-009 の追記 5b） */
  methodCall(e, st, obj, arrow, name) {
    const ovs = st.cls.ovs.get(name);
    const ov = this.pickOverload(e.arguments, ovs, `${st.tag}::${name}`, e);
    if (!this.accessible(st, ov.access)) {
      throw this.error(`${st.tag}::${name} は ${ov.access} なので、${ov.access === 'private' ? 'クラスの外' : 'クラスとその派生クラスの外'}からは呼べません`, e,
        `'${gppTypeName(ov.type.ret)} ${st.tag}::${name}(${ov.type.params.map(gppTypeName).join(', ')})' is ${ov.access} within this context`);
    }
    // static のメンバー関数の中から、オブジェクトなしで static でないメンバー関数は呼べない（ADR-023）
    if (!obj && !ov.isStatic && this.fn?.isStatic) {
      throw this.error(`${name} は static でないメンバー関数なので、static のメンバー関数の中からはオブジェクトなしで呼べません`, e,
        `cannot call member function '${gppTypeName(ov.type.ret)} ${st.tag}::${name}(${ov.type.params.map(gppTypeName).join(', ')})' without object`);
    }
    // const のオブジェクト（const のメンバー関数の中の自分も）で、const でないメンバー関数は呼べない（ADR-025）
    if (!ov.isStatic && !ov.isConst) {
      if (obj && arrow && this.pointeeConst(obj)) throw this.discardsError(obj, `${name}()`, e, true);   // const P *q の q->set()（ADR-026）
      if (obj ? (arrow ? obj.type === 'ThisExpression' && this.fn?.constMethod : !!this.readOnly(obj)) : this.fn?.constMethod) {
        throw this.discardsError(obj && !arrow ? obj : null, `${name}()`, e);
      }
    }
    e.defaultArgs = this.checkArgs(e.arguments, ov.type, ov.params, `${st.tag}::${name}`);
    e.method = { key: ov.key, obj: ov.isStatic ? null : obj, arrow, owner: st, isStatic: ov.isStatic };
    // 仮想関数：呼ぶ関数は、実行するときにオブジェクトの実際の型の表から選ぶ（Animal::speak() と書いたら選ばない。Phase 7）
    if (ov.virtual && !e.callee.qualifier) e.method.vsig = vsig(name, ov.type);
    if ((isStruct(ov.type.ret) && this.needsDtor(ov.type.ret)) || ownsDtor(ov.type.ret)) e.tempDtor = true;
    return this.callResult(e, ov.type.ret);
  }

  /**
   * クラスの変数の初期化（ADR-009 の追記 5b）：Counter c("a")・Counter d;・Counter e = Counter(5)（作る式を直接この変数に）・
   * Counter f{1, 2}（コンストラクタがなければ集成体の初期化）・Counter g = c;（写す）
   */
  classVar(d) {
    const st = d.ctype;
    if (st.abstract) throw this.error(`${st.tag} は純粋仮想関数（= 0）のある抽象クラスなので、変数にできません（派生クラスの変数にするか、ポインタ・参照で使います）`, d, `cannot declare variable '${d.id.name}' to be of abstract type '${st.tag}'`);
    let brace = d.brace;
    if (d.init?.type === 'ConstructExpression' && d.init.ctype === st) { brace = d.init.brace; d.ctorArgs = d.init.args; d.ctorAt = d.init; d.init = null; }
    if (d.ctorArgs?.some(a => a.initList) && this.ctorsOf(st)) throw this.unsupportedError(`コンストラクタの引数に { … } を書くこと（${d.id.name}。引数の型の名前を付けて書きます）`, d, 'braced initializer lists as constructor arguments');
    // C b(a)・C b{a}（同じクラスの値から作る）：写すコンストラクタを書いていなければ、コンパイラが作るもので写す（C b = a; と同じ。ADR-020）
    if (d.ctorArgs?.length === 1 && !userCopyCtor(st) && sameType(this.expr(d.ctorArgs[0]), st)) { d.init = d.ctorArgs[0]; d.ctorArgs = null; brace = false; }
    if (d.ctorArgs && brace && !this.ctorsOf(st)) {   // P p{1, 2}・P p = P{1, 2}：コンストラクタのない構造体はフィールドを順に
      d.init = { type: 'ArrayExpression', initList: true, elements: d.ctorArgs, loc: d.loc, range: d.range };
      d.ctorArgs = null;
    }
    if (d.init) {
      this.initializer(d.init, st, d);
      if (d.init.type === 'CallExpression') d.init.prvalueConsumed = true;
    } else {
      d.ctor = this.resolveCtor(st, d.ctorArgs ?? [], d);
      d.defaultArgs = d.defaultArgs ?? [];
    }
    d.needsDtor = this.needsDtor(st);
  }

  /** コンストラクタの初期化リスト（: count(0), name(n)・: Counter("anon")。ADR-009 の追記 5b） */
  initList(fn) {
    const st = fn.owner;
    // 基底クラスの初期化を書いていなければ、基底クラスの既定のコンストラクタ（引数なしで呼べるもの）が要る
    if (st.base && !fn.initList.some(it => it.name === st.base.tag || it.name === st.tag) && this.ctorsOf(st.base)) {
      const ok = this.ctorsOf(st.base).some(o => (o.params ?? []).every(p => p.defaultArg));
      if (!ok) throw this.error(`基底クラス ${st.base.tag} のコンストラクタに渡す値がありません（: ${st.base.tag}(…) と書きます）`, fn, `no matching function for call to '${st.base.tag}::${st.base.tag}()'`);
    }
    for (const it of fn.initList) {
      if (it.name === st.tag) { it.delegate = this.resolveCtor(st, it.args, it); continue; }
      // 基底クラスのコンストラクタ（: Animal(4)。Phase 7）
      if (st.base && it.name === st.base.tag) { it.baseInit = true; it.ctor = this.resolveCtor(st.base, it.args, it); continue; }
      const f = st.fields.find(x => x.name === it.name && (x.owner ?? st) === st);
      if (!f) throw this.error(`${st.tag} にフィールド ${it.name} はありません${st.fields.some(x => x.name === it.name) ? '（基底クラスのフィールドは、基底クラスのコンストラクタで初期化します）' : ''}`, it, `class '${st.tag}' does not have any field named '${it.name}'`);
      it.field = f;
      if (isStruct(f.type) && f.type.cls) { it.ctor = this.resolveCtor(f.type, it.args, it); continue; }
      if (it.args.length > 1 && isStringType(f.type)) {   // : line(3, '-')
        it.args = [{ type: 'ConstructExpression', ctype: T.string, args: it.args, brace: false, loc: it.loc, range: it.range }];
      }
      if (it.args.length > 1) throw this.error(`フィールド ${it.name} の初期化の値は 1 つです`, it, `expression list treated as compound expression in mem-initializer`);
      if (it.args.length === 1) { this.rvalue(it.args[0]); this.convertible(it.args[0], f.type, it.args[0], 'init'); }
    }
  }

  /** C++ の関数の宣言・定義を、同じ名前の関数の組（多重定義）に足す */
  addOverload(node, defined) {
    const name = node.id.name;
    let info = this.globals.get(name);
    if (info?.kind === 'template') throw this.unsupportedError(`関数テンプレートと同じ名前（${name}）の関数・変数`, node, 'overloading a function template with another declaration');
    if (info && info.kind !== 'func') throw this.error(`${name} はすでに宣言されています`, node, `'${name}' redeclared as different kind of entity`);
    if (!info) this.globals.set(name, (info = { kind: 'func', type: node.ctype, defined: false, overloads: [] }));
    const same = info.overloads.find(ov => ov.type.params.length === node.ctype.params.length && ov.type.variadic === node.ctype.variadic
      && ov.type.params.every((p, i) => sameType(p, node.ctype.params[i])));
    // 可変長引数の関数（f(int n, ...)）と同じ名前の関数を並べるのはまだ（どれを呼ぶかの決まりが込み入る。ADR-032）
    if (!same && info.overloads.length && (node.ctype.variadic || info.overloads.some(ov => ov.type.variadic))) {
      throw this.unsupportedError(`可変長引数の関数と同じ名前（${name}）の関数`, node, 'overloading a variadic function');
    }
    const sig = `${name}(${node.ctype.params.map(p => gccTypeName(p)).join(', ')})`;
    if (same) {
      if (!sameType(same.type.ret, node.ctype.ret)) {
        throw this.error(`関数 ${name} は、引数が同じで戻り値の型が違う宣言があります（戻り値の型だけでは区別できません）`, node,
          `ambiguating new declaration of '${gccTypeName(node.ctype.ret)} ${sig}'`);
      }
      if (defined && same.defined) throw this.error(`関数 ${name} の定義が 2 つあります`, node, `redefinition of '${gccTypeName(node.ctype.ret)} ${sig}'`);
      same.nodes.push(node);
      // プロトタイプに書いた既定値（void put(string s, int n = 3);）は、定義（void put(string s, int n) { … }）にも効く（XR-085 で見つけた）
      const keepDefaults = (to, from) => (from ?? []).forEach((q, i) => { if (q.defaultArg && to?.[i] && !to[i].defaultArg) to[i].defaultArg = q.defaultArg; });
      if (defined) { keepDefaults(node.params, same.params); same.defined = true; same.node = node; same.params = node.params; }
      else keepDefaults(same.params, node.params);
    } else {
      info.overloads.push({ type: node.ctype, defined, node, nodes: [node], params: node.params });
    }
    if (defined) info.defined = true;
    if (name === 'main' && defined) info.node = node;
  }

  /**
   * 多重定義した関数のうち、引数に合うものを選ぶ（ADR-009 の追記 5a）。g++ と同じ考え方で、引数ごとに
   * 完全に一致（0）・格上げ（1：char・short・bool → int、float → double）・変換（2）を比べ、どの引数でも負けず、
   * どれかで勝つものを選ぶ。合うものがない・1 つに決まらないときは g++ と同じ文面で止める
   */
  resolveOverload(e, info) {
    return this.pickOverload(e.arguments, info.overloads, e.callee.name, e);
  }

  functionDef(fn) {
    // va_list を受け取る・返す関数（vprintf のような関数を書くこと）はまだ（ADR-031）
    const vp = fn.params.find(p => hasValist(p.ctype));
    if (vp || hasValist(fn.returnType)) throw this.unsupportedError('va_list を受け取る・返す関数', vp ?? fn, 'a function taking or returning a va_list');
    // stringstream を値で返す関数はまだ（本物は移して返す。ADR-052 ★2）
    if (isStream(fn.returnType) && fn.returnType.sstream) throw this.unsupportedError(`${typeName(fn.returnType)} を値で返す関数（呼ぶ側で作って、参照 ${typeName(fn.returnType)} & の引数で渡します）`, fn, `functions returning 'std::${fn.returnType.name}' by value`);
    this.fn = fn;
    this.scopes.push(new Map());
    for (const p of fn.params) if (p.name) this.declare(p.name, { kind: 'var', type: p.ctype, param: true, arrayParam: !!p.arrayParam, isConst: !!p.isConst, selfConst: !!p.selfConst }, p);
    if (fn.isCtor) this.initList(fn);
    this.returns = [];
    if (autoRet(fn.returnType)) fn.autoReturn = fn.returnType;   // ADR-039
    this.labelledBody(fn.body);
    if (fn.autoReturn && !fn.autoDeduced) this.setReturnType(fn, T.void);   // return のない auto の関数は void
    this.returnMoves(fn, this.returns);
    this.returns = null;
    this.scopes.pop();
    this.fn = null;
  }

  /**
   * return x; の x を、写すか・移すか・そのまま返すか（ADR-019）。g++ と同じく：すべての return が同じローカル変数を返すなら、
   * その変数をそのまま呼び出し元へ渡す（NRVO。s.nrvo）。ほかの、値で受け取った引数・ローカル変数を返す return は、中身を返り値へ移す
   * （s.moveOut。string・vector・map は空になる。クラスはフィールドごとに移す）
   */
  returnMoves(fn, returns) {
    const ret = fn.returnType;
    if (!ret || isRef(ret) || !(isStruct(ret) || isStringType(ret) || isVector(ret) || isMap(ret) || isSmart(ret))) return;
    const auto = (r) => r.info && !r.info.isStatic && !isRef(r.info.type) && sameType(r.info.type, ret) && (r.info.param || r.info.local);
    const named = returns.filter(r => r.s.argument);
    if (isSmart(ret)) { for (const r of named) if (auto(r)) r.s.moveOut = true; return; }   // return p;：ローカルのスマートポインタは移す（ADR-046）
    const first = named[0]?.info;
    if (first && !first.param && named.every(r => r.info === first) && auto(named[0])) {
      for (const r of named) { r.s.nrvo = true; r.s.argument.copyCtor = false; }   // そのまま渡すので写さない
      return;
    }
    for (const r of named) if (auto(r) && !r.info.isConst) r.s.moveOut = true;
  }

  /**
   * static のデータメンバーの定義（クラスの外の int Counter::count = 0;、またはクラスの中で値を決めたもの。ADR-023）：
   * クラスの宣言と合わせ、メンバー関数の本体と同じ束縛を返す
   */
  staticDefinition(d) {
    let sm = d.staticMember;
    if (!sm) {
      const st = this.ast.structs.get(d.staticOwner) ?? [...this.ast.structs.values()].find(x => x.tag === d.staticOwner);
      if (!st?.cls) throw this.error(`クラス ${d.staticOwner} がありません`, d, `'${d.staticOwner}' has not been declared`);
      const name = d.id.name.slice(d.staticOwner.length + 2);
      sm = st.cls.statics.find(x => x.name === name);
      if (!sm) throw this.error(`${d.id.name} は、クラス ${st.tag} の static のメンバーとして宣言されていません`, d, `'${gppTypeName(d.ctype)} ${d.id.name}' is not a static data member of 'class ${st.tag}'`);
      if (sm.defined) throw this.error(`${d.id.name} の定義が 2 つあります`, d, `redefinition of '${gppTypeName(sm.type)} ${d.id.name}'`);
      if (!sameType(sm.type, d.ctype)) throw this.error(`${d.id.name} の型が、クラスの中の宣言（${typeName(sm.type)}）と違います`, d, `conflicting declaration '${gppTypeName(d.ctype)} ${d.id.name}'`);
      sm.defined = true;
    }
    sm.binding.node = d;
    return sm.binding;
  }

  varDecl(decl) {
    this.varDecls(decl);
    // const int m = n;（動かすまで決まらない値の const）は、constexpr の初期化子に使えない
    if (this.ast.lang === 'cpp') for (const d of decl.declarations) if (d.isConst && d.binding && this.notConstant(d.init)) this.nonConstant.add(d.binding);
    for (const d of decl.declarations) if (d.constUsed && d.binding) d.binding.constUsed = true;   // 配列の大きさなどに使った定数（notices.js）
    if (decl.constexpr) this.constexprDecl(decl);
  }

  varDecls(decl) {
    for (const d of decl.declarations) {
      if (d.bindNames) { this.bindingDecl(d); continue; }   // auto [a, b] = p;（ADR-035）
      if (isVoid(d.ctype)) throw this.error(`変数 ${d.id.name} の型を void にはできません`, d, `variable or field '${d.id.name}' declared void`);
      if (isStruct(d.ctype) && !d.ctype.fields) {
        // struct tm・struct timespec（標準のヘッダーの構造体。ADR-053）
        if (['tm', 'timespec'].includes(d.ctype.tag) && ['time.h', 'pthread.h'].some(h => this.ast.includes.includes(h))) throw this.existsButLater(`struct ${d.ctype.tag}`, d, `'struct ${d.ctype.tag}'`);
        throw this.error(`struct ${d.ctype.tag} の中身（フィールド）が定義されていません`, d, `storage size of '${d.id.name}' isn't known`);
      }
      // 初期化子の中では、宣言した変数がもう見える（int x = x; は C では正しいが値は不定）
      // node・local・isStatic：注意（使わない変数など。notices.js）に使う
      // 構文木から循環しないよう、宣言のノードでなく名前と位置を持つ（画面は値を JSON にして比べる。変数を指すポインタは
      // スコープ → 関数 → 構文木をたどる）
      if (isVector(d.ctype)) {
        d.binding = { kind: 'var', type: d.ctype, name: d.id.name, loc: d.id.loc, local: !!this.fn, isStatic: !!decl.static, isConst: !!d.isConst };
        this.declare(d.id.name, d.binding, d);
        d.vecInit = this.vectorInit(d.ctype, d.ctorArgs, d.brace, d.init, d);
        continue;
      }
      if (isMap(d.ctype)) {
        d.binding = { kind: 'var', type: d.ctype, name: d.id.name, loc: d.id.loc, local: !!this.fn, isStatic: !!decl.static, isConst: !!d.isConst };
        this.declare(d.id.name, d.binding, d);
        d.mapInit = this.mapInit(d.ctype, d.ctorArgs, d.brace, d.init, d);
        continue;
      }
      if (d.ctorArgs?.length > 1 && isStringType(d.ctype)) {   // string s(3, 'x')
        d.init = { type: 'ConstructExpression', ctype: T.string, args: d.ctorArgs, brace: d.brace, loc: d.loc, range: d.range };
        d.ctorArgs = null;
      }
      if (d.ctorArgs && isPair(d.ctype)) {   // pair<int, int> p(1, 2)・p{1, 2}・p(q)・p{}（ADR-033）
        if (d.ctorArgs.length === 1 && !d.brace && !isPair(decay(this.expr(d.ctorArgs[0])))) throw this.pairArgsError(d.ctype, d.ctorArgs, true, d);
        if (d.ctorArgs.length === 1 && !d.brace) d.init = d.ctorArgs[0];
        else d.init = { type: 'ArrayExpression', initList: true, elements: d.ctorArgs, parenArgs: !d.brace, loc: d.loc, range: d.range };
        d.ctorArgs = null;
      }
      if (d.ctorArgs && isSmart(d.ctype)) {   // unique_ptr<int> p(new int(3))・p{}・p(move(q))（ADR-046）：直接の初期化はポインタから作れる
        if (d.ctorArgs.length > 1) throw this.unsupportedError(`${typeName(d.ctype)} を 2 つ以上の値から作ること（デリーター）`, d, `std::${d.ctype.smart}_ptr with a deleter`);
        d.init = d.ctorArgs[0] ?? null;
        if (d.init) d.init.smartDirect = true;
        d.ctorArgs = null;
      }
      if (isStream(d.ctype) && d.ctype.sstream) this.sstreamDecl(d);   // stringstream ss;・istringstream in(s);（ADR-052）
      if (isSyncType(d.ctype) || isDuration(d.ctype)) { this.threadDecl(d, decl); continue; }   // thread・mutex・lock_guard・atomic・chrono の時間（ADR-048）
      if (d.ctorArgs && !(isStruct(d.ctype) && d.ctype.cls)) {
        // int x(3)・int y{4}（数の直接の初期化）
        if (d.ctorArgs.length > 1) throw this.error(`${d.id.name} の初期化の値は 1 つです`, d, 'expression list treated as compound expression in initializer');
        d.init = d.ctorArgs[0] ?? null;
        // int k{};（空の { } は 0 で初期化する。値の初期化）
        if (!d.init && d.brace && (isArith(d.ctype) || isPointer(d.ctype))) d.init = { type: 'Literal', value: 0, raw: '0', ctype: T.int, loc: d.loc, range: d.range };
        d.ctorArgs = null;
      }
      if (isAuto(d.ctype)) {
        this.deduceAuto(d);
        if (isSyncType(d.ctype)) { this.threadDecl(d, decl); continue; }   // auto f = async(g);・auto t = thread(f);（ADR-048 段階 2）
      }
      // va_list は関数の中のふつうの変数だけ（ADR-031）
      if (hasValist(d.ctype) && (d.ctype !== T.valist || !this.fn || decl.static)) {
        throw this.unsupportedError('va_list を、関数の中のふつうの変数のほか（配列・ポインタ・構造体・グローバル変数・static の変数）に使うこと', d, 'a va_list other than a local variable');
      }
      // std::out_of_range e("bad");：例外のクラスのオブジェクトを変数として作ることはまだ（throw out_of_range("…") と catch は使える。ADR-030）
      if (isExc(d.ctype) || (isRef(d.ctype) && isExc(d.ctype.to))) throw this.unsupportedError('例外のクラスのオブジェクトを変数として作ること', d, 'an exception object as a variable');
      d.binding = { kind: 'var', type: d.ctype, name: d.id.name, loc: d.id.loc, local: !!this.fn, isStatic: !!decl.static, isConst: !!d.isConst, selfConst: !!d.selfConst };
      if (d.staticOwner || d.staticMember) d.binding = this.staticDefinition(d);
      this.declare(d.id.name, d.binding, d);
      if (isStruct(d.ctype) && d.ctype.cls) { this.classVar(d); continue; }
      if (isRef(d.ctype)) {
        if (!d.init) throw this.error(`参照 ${d.id.name} には、宣言のときに結び付ける変数を書きます（int &${d.id.name} = x;）`, d, `'${d.id.name}' declared as reference but not initialized`);
        d.init.refBind = this.bindRef(d.init, d.ctype, d.init);
        continue;
      }
      if (isArray(d.ctype)) this.classArray(d);
      if (d.init) this.initializer(d.init, d.ctype, d);
      if (d.arrayElem) for (const e of d.init?.elements ?? []) if (['ConstructExpression', 'CallExpression'].includes(e.type)) e.prvalueConsumed = true;
    }
  }

  /**
   * constexpr の変数の初期化子は、コンパイルのときに決まる値だけ（ADR-053）：定数でない変数と、constexpr でない関数の呼び出しを
   * 誤りとする（g++ と同じ文面）。クラスのメンバー関数の呼び出しは調べない
   */
  constexprDecl(decl) {
    for (const d of decl.declarations) {
      const t = d.ctype;
      if (isStringType(t) || isVector(t) || isMap(t)) throw this.error(`constexpr の変数 ${d.id.name} の型を ${typeName(t)} にはできません（数・ポインタ・配列などだけです。const を使います）`, d, `the type ${isStringType(t) ? "'const std::string' {aka 'const std::__cxx11::basic_string<char>'}" : `'const ${gppFull(t)}'`} of 'constexpr' variable '${d.id.name}' is not literal`);
      const init = d.init ?? d.ctorArgs;
      if (!init && !isStruct(t)) throw this.error(`constexpr の変数 ${d.id.name} には、宣言のときに値を書きます`, d, `uninitialized 'const ${d.id.name}'`);
      const bad = this.notConstant(init);
      if (bad) throw bad;
    }
  }

  /** コンパイルのときに決まらない所の誤り（なければ null） */
  notConstant(e) {
    if (Array.isArray(e)) { for (const x of e) { const bad = this.notConstant(x); if (bad) return bad; } return null; }
    if (!e || typeof e !== 'object' || e.type === 'SizeofExpression' || e.type === 'LambdaExpression' || (e.type === 'UnaryExpression' && e.operator === '&')) return null;
    if (e.type === 'Identifier') {
      const b = e.binding;
      if (b?.kind !== 'var' || (b.isConst && !this.nonConstant.has(b)) || isArray(b.type) || isStruct(b.type)) return null;
      return this.error(`constexpr の値は、プログラムを動かす前に決まる値だけで作ります（${e.name} は動かすまで決まりません）`, e, `the value of '${e.name}' is not usable in a constant expression`);
    }
    if (e.type === 'CallExpression' && e.callee.type === 'Identifier') {
      const f = this.lookup(e.callee.name);
      const nodes = f?.kind === 'func' ? (f.overloads ?? []).flatMap(o => o.nodes ?? o.node ?? []) : [];
      if (nodes.length && !nodes.some(n => n.constexpr)) {
        return this.error(`constexpr の値を作る式からは、constexpr を付けた関数だけを呼べます（${e.callee.name} には付いていません）`, e, `call to non-'constexpr' function '${gppTypeName(nodes[0].returnType)} ${e.callee.name}(${nodes[0].ctype.params.map(gppTypeName).join(', ')})'`);
      }
      return this.notConstant(e.arguments);
    }
    return this.notConstant(['left', 'right', 'argument', 'test', 'consequent', 'alternate', 'elements', 'args', 'arguments', 'object', 'property'].flatMap(k => (k === 'property' && !e.computed ? [] : e[k] ?? [])));
  }

  /**
   * クラスの配列（ADR-021）：C a[3];・C b[3] = {C(1), 2};。要素ごとにコンストラクタを呼び（{ } に書かなかった要素は引数のない
   * コンストラクタ）、スコープの終わりに後ろの要素からデストラクタを呼ぶ
   */
  classArray(d) {
    let et = d.ctype, n = 1;
    while (isArray(et)) { n *= et.length; et = et.of; }
    if (!isStruct(et) || !et.cls) return;
    if (et.abstract) throw this.error(`${et.tag} は純粋仮想関数（= 0）のある抽象クラスなので、配列にできません`, d, `cannot declare array '${d.id.name}' to be of abstract type '${et.tag}'`);
    let given = 0;
    if (d.init?.initList) {
      if (et !== d.ctype.of) throw this.unsupportedError('クラスの 2 次元の配列を { } で初期化すること', d.init, 'initializing a multidimensional array of class objects');
      given = d.init.elements.length;
      // {5, 6}：要素の型と違う値は、その値を引数にしたコンストラクタで作る（C c[2] = {C(5), C(6)}; と同じ）
      d.init.elements = d.init.elements.map(e => {
        if (e.designator || !this.ctorsOf(et)) return e;
        if (e.initList) return { type: 'ConstructExpression', ctype: et, args: e.elements, brace: true, loc: e.loc, range: e.range };
        return sameType(decay(this.expr(e)), et) ? e : { type: 'ConstructExpression', ctype: et, args: [e], brace: false, loc: e.loc, range: e.range };
      });
    }
    const ctors = this.ctorsOf(et);
    if (given < n && ctors) {
      const def = ctors.find(o => (o.params ?? []).every(p => p.defaultArg));
      if (!def) {
        throw this.error(`${et.tag} には引数のないコンストラクタがないので、配列 ${d.id.name} の要素を作れません（{ } にすべての要素を書きます）`, given ? d.init : d,
          given ? `could not convert '<brace-enclosed initializer list>()' from '<brace-enclosed initializer list>' to '${et.tag}'` : `no matching function for call to '${et.tag}::${et.tag}()'`);
      }
      d.arrayCtor = def.key;
      d.arrayDefaults = (def.params ?? []).map(p => p.defaultArg);
    }
    d.arrayElem = et;
    d.arrayCount = n;
    d.arrayFrom = given;
    d.arrayDtor = this.needsDtor(et);
  }

  initializer(init, type, d, toConst = d?.type === 'VariableDeclarator' ? !!d.isConst : undefined) {   // toConst：ADR-027
    if (init.initList && isAdapter(type)) {   // set<int> s = {3, 1, 2};（vector の要素の set・queue。ADR-034）
      init.adapterInit = this.adapterInit(type, null, false, init, d);
      return;
    }
    if (init.initList && isVector(type)) {   // {1, 2, 3}・{{1, 2}, {3}}（ADR-009 の追記 5c）
      for (const e of init.elements) this.initializer(e, type.of, d, undefined);
      return;
    }
    if (init.initList && isPair(type)) {   // {1, 2}・{}（pair のコンストラクタ。値は 0 か 2 つ。ADR-033）
      if (init.elements.length === 1 && !init.parenArgs) { this.initializer(init.elements[0], type, d, toConst); return; }   // pair<…> p{q}
      if (init.elements.length !== 0 && init.elements.length !== 2) throw this.pairArgsError(type, init.elements, init.parenArgs, init);
      init.elements.forEach((e, i) => { e.field = type.fields[i].name; this.initializer(e, type.fields[i].type, d, undefined); });
      return;
    }
    if (init.initList) {
      if (isArray(type)) {
        let i = 0;
        for (const e of init.elements) {
          if (e.designator?.field) throw this.error('配列の初期化に .名前 = は使えません', e, 'field name not in record or union initializer');
          if (e.designator) i = e.designator.index;
          if (i >= type.length) throw this.error(`配列 ${d.id.name} の初期化子が多すぎます`, e, 'excess elements in array initializer');
          this.initializer(e, type.of, d, toConst);
          i++;
        }
        return;
      }
      if (isStruct(type)) {
        let i = 0;
        for (const e of init.elements) {
          if (e.designator?.field) {
            i = type.fields.findIndex(f => f.name === e.designator.field);
            if (i < 0) throw this.error(`${typeName(type)} にフィールド ${e.designator.field} はありません`, e, `'${typeName(type)}' has no member named '${e.designator.field}'`);
          }
          if (i >= type.fields.length) throw this.error(`${typeName(type)} の初期化子が多すぎます`, e, 'excess elements in struct initializer');
          e.field = type.fields[i].name;
          this.initializer(e, type.fields[i].type, d, !!type.fields[i].isConst);
          i++;
        }
        return;
      }
      if (init.elements.length !== 1) throw this.error('{ } の中に値が多すぎます', init, 'excess elements in scalar initializer');
      this.initializer(init.elements[0], type, d, toConst);
      return;
    }
    if (isArray(type) && init.isString && (type.of === T.char || type.of === T.uchar || type.of === T.schar)) {
      if (init.value.length > type.length) throw this.error(`文字列が配列 ${d.id.name} に入りきりません`, init, 'initializer-string for array of \'char\' is too long');
      init.ctype = init.ctype ?? type;
      return;
    }
    if (isArray(type)) throw this.error(`配列 ${d.id.name} は { … } で初期化します`, init, 'invalid initializer');
    if (type === T.valist) throw this.error(`va_list の変数 ${d.id.name} は = で初期化できません（va_start か va_copy で始めます）`, init, this.ast.lang === 'cpp' ? 'array must be initialized with a brace-enclosed initializer' : 'invalid initializer');
    this.expr(init);
    this.sequence(init);
    this.convertible(init, type, init, 'init', undefined, toConst);
    this.markCopy(init, type);
  }

  block(b, functionBody = false) {
    if (!functionBody) this.scopes.push(new Map());
    const top = { b, i: 0 };
    this.blockStack?.push(top);
    for (const [i, s] of b.body.entries()) { top.i = i; this.stmt(s); }
    this.blockStack?.pop();
    if (!functionBody) this.scopes.pop();
  }

  /**
   * 関数（ラムダ式）の本体：ラベルを集めてから検査し、終わりに goto を確かめる（ADR-049）。
   * 飛べるのは、goto を含むブロックか、その外側のブロックにじかに置いたラベルだけ（★1 案 a）
   */
  labelledBody(body) {
    this.labels = new Map();
    this.gotos = [];
    this.blockStack = [];
    const collect = (n, block, index) => {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'LabeledStatement') {
        if (this.labels.has(n.label.name)) throw this.error(`ラベル ${n.label.name} が 2 つあります（ラベルの名前は、関数の中で 1 つずつにします）`, n, `duplicate label '${n.label.name}'`);
        this.labels.set(n.label.name, { node: n, block, index });
        if (block) (block.labelIndex ??= new Map()).set(n.label.name, index);
        return;
      }
      if (n.type === 'BlockStatement') { n.body.forEach((c, i) => collect(c, n, i)); return; }
      if (n.type === 'SwitchStatement') { for (const c of n.cases) for (const x of c.consequent) collect(x, null, -1); return; }
      for (const k of ['consequent', 'alternate', 'body', 'block', 'handlers', 'handler', 'finalizer']) {
        const v = n[k];
        if (Array.isArray(v)) v.forEach(x => collect(x, null, -1));
        else if (v && typeof v === 'object' && v.type) collect(v, null, -1);
      }
    };
    collect(body, null, -1);
    this.block(body, true);
    for (const g of this.gotos) {
      const name = g.node.label.name;
      const info = this.labels.get(name);
      if (!info) throw this.error(`ラベル ${name} がありません（goto ${name}; で飛ぶ先に「${name}:」を書きます）`, g.node, `label '${name}' used but not defined`);
      info.node.used = true;
      const at = g.stack.find(t => t.b === info.block);
      if (!at) throw this.unsupportedError('goto でブロック（ループの本体など）の中へ飛ぶこと', g.node, 'jumping into a block with goto');
      // C++：前へ飛んで、初期化つきの宣言を飛び越えるのは誤り（g++ と同じ。C は通し、飛び越えた変数は値を入れていない状態で作る。★2 案 a）
      if (this.ast.lang === 'cpp' && info.index > at.i) {
        for (const s of info.block.body.slice(at.i + 1, info.index)) {
          if (s.type !== 'VariableDeclaration' || s.static) continue;
          const d = s.declarations.find(d => !trivialDecl(d));
          if (d) {
            throw this.error(`goto ${name} が、変数 ${d.id?.name ?? ''} の初期化を飛び越えます（C++ では書けません。宣言を { } で囲むか、goto より前に移します）`, info.node, `jump to label '${name}'`);
          }
        }
      }
    }
  }

  stmt(s) {
    switch (s.type) {
      case 'BlockStatement': this.block(s); return;
      case 'VariableDeclaration': this.varDecl(s); return;
      case 'ExpressionStatement': s.expression.discarded = true; this.expr(s.expression); this.sequence(s.expression); return;
      case 'EmptyStatement': case 'BreakStatement': case 'ContinueStatement': case 'LabeledStatement': return;
      case 'GotoStatement':   // ADR-049：飛ぶ先は関数の終わりで確かめる（後ろにあるラベルへも飛べる）
        this.gotos.push({ node: s, stack: this.blockStack.map(t => ({ b: t.b, i: t.i })) });
        return;
      case 'ForOfStatement': this.forOf(s); return;
      case 'ThrowStatement':   // throw 式;・throw;（ADR-009 の追記 5c）
        if (s.argument) {
          const t = this.rvalue(s.argument);
          this.sequence(s.argument);
          s.throwType = s.argument.isString ? ptr(T.char) : decay(t);
          if (s.argument.lvalue) this.copyUnsupported(s.throwType, s.argument, ' throw で投げること');
          if (isStruct(s.throwType) && ['ConstructExpression', 'CallExpression'].includes(s.argument.type)) s.argument.prvalueConsumed = true;
        }
        return;
      case 'TryStatement':
        this.block(s.block);
        for (const h of s.handlers) {
          this.scopes.push(new Map());
          if (h.param?.name) {
            h.binding = { kind: 'var', type: h.param.ctype, name: h.param.name, loc: h.param.loc, local: true, param: true };
            this.copyUnsupported(h.param.ctype, h.param, '値として catch すること');
            this.declare(h.param.name, h.binding, h.param);
          }
          this.block(h.body);
          this.scopes.pop();
        }
        return;
      case 'IfStatement': this.cond(s.test); this.stmt(s.consequent); if (s.alternate) this.stmt(s.alternate); return;
      case 'WhileStatement': this.cond(s.test); this.stmt(s.body); return;
      case 'DoWhileStatement': this.stmt(s.body); this.cond(s.test); return;
      case 'ForStatement':
        this.scopes.push(new Map());
        if (s.init?.type === 'VariableDeclaration') this.varDecl(s.init); else if (s.init) { this.expr(s.init); this.sequence(s.init); }
        if (s.test) this.cond(s.test);
        if (s.update) { this.expr(s.update); this.sequence(s.update); }
        this.stmt(s.body);
        this.scopes.pop();
        return;
      case 'SwitchStatement': {
        const t = this.rvalue(s.discriminant);
        this.sequence(s.discriminant);
        if (!isInteger(t)) throw this.error('switch の ( ) の中は整数にします', s.discriminant, 'switch quantity not an integer');
        const seen = new Set();
        for (const c of s.cases) {
          if (c.test) {
            if (seen.has(c.test.constValue)) throw this.error(`case ${c.test.constValue} が 2 つあります`, c, 'duplicate case value');
            seen.add(c.test.constValue);
          }
          this.scopes.push(new Map());
          for (const x of c.consequent) this.stmt(x);
          this.scopes.pop();
        }
        return;
      }
      case 'ReturnStatement': {
        // 戻り値の型を書いていないラムダ式：最初の return の型にする（その後の return も同じ型。g++ と同じ）
        if (this.fn.deduceReturn) {
          const t = s.argument ? decay(this.rvalue(s.argument)) : T.void;
          const deduced = isRef(t) ? t.to : t;
          if (this.fn.returnType && !sameType(this.fn.returnType, deduced)) {
            throw this.error(`ラムダ式の return の型が、${typeName(this.fn.returnType)} と ${typeName(deduced)} で違います（-> 型 で戻り値の型を書きます）`, s,
              `inconsistent types '${gppTypeName(this.fn.returnType)}' and '${gppTypeName(deduced)}' deduced for lambda return type`);
          }
          this.fn.returnType = deduced;
          return;
        }
        if (this.fn.autoReturn) this.deduceReturn(s);   // auto の戻り値（ADR-039）
        const ret = this.fn.returnType;
        if (isRef(ret) && !isStream(ret.to)) {   // 参照を返す関数（Phase 8）：return のあとは、関数が終わっても残る変数
          if (!s.argument) throw this.error(`関数 ${this.fn.id.name} は参照を返す関数です（return のあとに変数を書きます）`, s, "'return' with no value, in function returning non-void");
          if (s.argument.ctype === undefined) this.expr(s.argument);
          const b = s.argument.binding;
          if (s.argument.type === 'Identifier' && b?.local && !b.isStatic && !isRef(b.type)) {
            throw this.error(`関数の中の変数 ${s.argument.name} への参照を返しています。関数が終わると ${s.argument.name} はなくなります（値で返すか、関数の外の変数を返します）`, s.argument,
              `reference to local variable '${s.argument.name}' returned`);
          }
          s.argument.refBind = this.bindRef(s.argument, ret, s.argument);
          if (s.argument.refBind === 'temp') {
            throw this.error('一時的な値への参照を返しています。関数が終わるとその値はなくなります（値で返します）', s.argument, 'returning reference to temporary');
          }
          return;
        }
        if (s.argument && isRef(ret) && isStream(ret.to)) {   // return os;（ostream& を返す。Phase 7c）
          if (!isStream(this.rvalue(s.argument))) throw this.error('ostream & を返す関数は、ストリーム（os・cout）を返します', s, `invalid initialization of reference of type 'std::ostream&'`);
          return;
        }
        if (s.argument) {
          this.braceExpr(s.argument, ret, 'return');   // return {1, 2};（ADR-033）
          const t = this.rvalue(s.argument);
          this.sequence(s.argument);
          this.returns?.push({ s, info: s.argument.type === 'Identifier' ? this.lookup(s.argument.name) : null });
          if (isVoid(ret) && !isVoid(t)) throw this.error(`void の関数 ${this.fn.id.name} は値を返せません`, s, "'return' with a value, in function returning void");
          if (!isVoid(ret)) this.convertible(s.argument, ret, s.argument, 'return', undefined, this.fn?.retConst);
          if ((isStruct(ret) || ownsDtor(ret)) && ['ConstructExpression', 'CallExpression'].includes(s.argument.type)) s.argument.prvalueConsumed = true;
          if (!isVoid(ret)) this.markCopy(s.argument, ret);
        } else if (!isVoid(ret) && this.fn.id.name !== 'main') {
          throw this.error(`関数 ${this.fn.id.name} は値を返す関数です（return のあとに値を書きます）`, s, "'return' with no value, in function returning non-void");
        }
        return;
      }
    }
    throw this.error(`まだ対応していない文です（${s.type}）`, s, `unsupported statement ${s.type}`);
  }

  /** 範囲 for（ADR-009 の追記 5a）。繰り返せるのは配列と std::string。変数の型は要素の型から（auto）、または要素から変換できる型 */
  forOf(s) {
    // for (int x : {5, 1, 4})：g++ は通す（initializer_list）。エンジンはまだ（ADR-034 で見つけた。これまでは誤りと言っていた）
    if (s.right.initList) throw this.unsupportedError('範囲 for の { … }（配列か vector に入れてから繰り返します）', s.right, 'range-based for over a braced list');
    const rt = this.expr(s.right);
    this.sequence(s.right);
    if (isAdapter(rt) && rt.adapter !== 'set') {   // queue・stack・priority_queue は範囲 for で繰り返せない（ADR-034）
      throw this.error(`${rt.adapter} は範囲 for で繰り返せません（${rt.adapter === 'queue' ? 'front() を読んで pop()' : 'top() を読んで pop()'} をくり返します）`, s.right,
        `no matching function for call to 'begin(${gppTypeName(rt)}&)'`);
    }
    // begin()・end() を書いたクラス（ADR-039）：要素は *__begin の型
    const user = this.ast.lang === 'cpp' && isStruct(rt) && rt.cls && this.methodOwner(rt, 'begin') && this.methodOwner(rt, 'end') ? this.userRange(s, rt) : null;
    const elem = user ? user.ctype : isArray(rt) || isVector(rt) ? rt.of : isStringType(rt) ? T.char : isMap(rt) ? rt.pair : null;
    // ふつうの関数の begin(r)・end(r)（g++ は引数の型から探して使う）はまだ（ADR-039）
    if (!elem && isStruct(rt) && this.globals.get('begin')?.kind === 'func' && this.globals.get('end')?.kind === 'func') {
      throw this.unsupportedError(`ふつうの関数の begin(${this.sourceOf(s.right)})・end(${this.sourceOf(s.right)}) を使う範囲 for（クラスのメンバー関数 begin()・end() にします）`, s.right, 'range-based for with non-member begin and end');
    }
    if (!elem) throw this.error(`範囲 for で繰り返せるのは配列と文字列です（${typeName(rt)} は繰り返せません）`, s.right, `'begin' was not declared in this scope`);
    if (user && !user.lvalue && (isRef(s.varType) && !s.varType.isConst)) {   // for (int &x : r) の operator* が値を返す
      const to = s.varType.to === T.auto ? elem : s.varType.to;
      throw this.error(`${typeName(rt)} の要素（*${this.sourceOf(s.right)} の値）は一時的な値なので、書き換えられる参照（${typeName(to)} &）では受け取れません（値か const の参照で受け取ります）`, s.right,
        `cannot bind non-const lvalue reference of type '${gppTypeName(to)}&' to an rvalue of type '${gppTypeName(elem)}'`);
    }
    if (s.bindNames) { this.forOfBinding(s, elem, user); return; }
    let vt = s.varType;
    // const の vector・文字列・配列（ADR-025）。set の要素はいつも const（並びの順を保つため。ADR-034）
    const ro = this.ast.lang === 'cpp' && (user ? user.lvalue && !!this.readOnly(user) : !!this.readOnly(s.right) || isAdapter(rt));
    if (vt === T.auto) vt = elem;
    else if (isRef(vt) && vt.to === T.auto) vt = ref(elem, vt.isConst || ro);   // for (auto &x : v) の x は const の参照
    if (isRef(vt) && ro && !vt.isConst && sameType(vt.to, elem)) {
      throw this.error(`${this.sourceOf(s.right)} は const なので、要素を書き換えられる参照（${typeName(vt)}）では受け取れません（const ${typeName(vt.to)} & にします）`, s.left,
        `binding reference of type ${refQuoted(vt.to)} to ${constTypeQuoted(elem)} discards qualifiers`);
    }
    if (isRef(vt)) {
      if (!sameType(vt.to, elem) && !vt.isConst && isPair(vt.to) && isPair(elem)) {   // for (pair<string, int> &kv : m)：map の要素は pair<const string, int>（ADR-033）
        throw this.error(`${typeName(vt)} の参照は、map の要素（キーが const の pair）に結び付けられません（pair<const キーの型, 値の型> & か auto & で受け取ります）`, s.left,
          `cannot bind non-const lvalue reference of type '${gppFull(vt.to)}&' to an rvalue of type '${gppFull(vt.to)}'`);
      }
      if (!sameType(vt.to, elem) && !vt.isConst) throw this.error(`${typeName(vt)} の参照は、${typeName(elem)} の要素に結び付けられません`, s.left, `cannot bind non-const lvalue reference of type '${gppTypeName(vt.to)}&' to a value of type '${gppTypeName(elem)}'`);
    } else {
      this.convertible({ ctype: elem, type: 'Identifier', loc: s.left.loc, lvalue: isSmart(elem), name: s.right.range ? this.sourceOf(s.right) : '…' }, vt, s.left, 'init');   // 要素を写す（unique_ptr は写せない。ADR-046）
      if (isVector(vt) && ownsSmart(vt)) this.smartVectorCopy(vt, s.left);
      if (isStruct(vt)) this.smartFieldCopy(vt, s.left);
    }
    s.varType = vt;
    s.elemType = elem;
    this.scopes.push(new Map());
    s.binding = { kind: 'var', type: vt, name: s.left.name, loc: s.left.loc, local: true, loopVar: true };
    this.copyUnsupported(vt, s.left, '範囲 for で値として受け取ること');
    this.declare(s.left.name, s.binding, s.left);
    this.stmt(s.body);
    this.scopes.pop();
  }

  /**
   * begin()・end() を書いたクラスの範囲 for（ADR-039）。C++ の決まりどおり auto &&__range = 範囲; auto __begin = __range.begin();
   * auto __end = __range.end(); for (; __begin != __end; ++__begin) { 変数 = *__begin; … } と読み、隠れた式（RangeTemp の変数を使う）を
   * ふつうの式として調べる（ポインタ・vector のイテレーター・自分で書いたイテレーターのクラスが、そのまま同じ規則で通る）。
   * 返すのは *__begin の式（ctype が要素の型、lvalue が参照・ポインタの先か）
   */
  userRange(s, rt) {
    const at = s.right;
    const base = { loc: at.loc, end: at.end, range: at.range, noRecord: true };
    const tmp = (slot, ctype, constRange = null) => ({ ...base, type: 'RangeTemp', slot, ctype, lvalue: true, constRange, text: this.sourceOf(at) });
    const constRange = this.readOnly(at);
    const call = (name) => {
      const obj = tmp('range', rt, constRange);
      const e = { ...base, type: 'CallExpression', arguments: [], callee: { ...base, type: 'MemberExpression', object: obj, property: { ...base, type: 'Identifier', name }, computed: false, arrow: false } };
      e.ctype = decay(this.methodCall(e, this.methodOwner(rt, name), obj, false, name));
      if (isStruct(e.ctype) && (this.needsDtor(e.ctype) || userCopyCtor(e.ctype))) {
        throw this.unsupportedError(`デストラクタ・写すコンストラクタを書いたイテレーターのクラス（${typeName(e.ctype)}）の範囲 for`, at, 'range-based for with an iterator class that has a destructor or a copy constructor');
      }
      return e;
    };
    s.rangeBegin = call('begin');
    s.rangeEnd = call('end');
    const B = s.rangeBegin.ctype, E = s.rangeEnd.ctype;
    s.rangeCond = { ...base, type: 'BinaryExpression', operator: '!=', left: tmp('begin', B), right: tmp('end', E) };
    this.expr(s.rangeCond);
    s.rangeInc = { ...base, type: 'UpdateExpression', operator: '++', prefix: true, argument: tmp('begin', B) };
    this.expr(s.rangeInc);
    s.rangeDeref = { ...base, type: 'UnaryExpression', operator: '*', argument: tmp('begin', B) };
    this.expr(s.rangeDeref);
    return s.rangeDeref;
  }

  /**
   * 範囲 for の構造化束縛（for (auto &[k, v] : m)。ADR-029）。要素（map の pair・構造体・配列）を分けて、名前ごとに
   * 要素の中の場所を受け持たせる。auto & なら要素の中を指す参照、auto なら写し。map のキー（first）は const
   */
  forOfBinding(s, elem, user = null) {
    const names = s.bindNames;
    const at = { loc: s.left.loc };
    const parts = this.decomposeParts(names, elem, at);
    const byRef = isRef(s.varType);
    const ro = byRef && !!this.readOnly(user ?? s.right);   // const の vector・map：参照で受け取っても書き換えられない（ADR-025）
    s.elemType = elem;
    s.bindParts = parts;
    this.scopes.push(new Map());
    s.bindings = this.declareParts(names, parts, byRef, s.bindConst, ro, true);
    this.stmt(s.body);
    this.scopes.pop();
  }

  /** 構造化束縛の名前を、分けた部分ごとに宣言する（ADR-029・ADR-035）。byRef なら部分を指す参照、でなければ写し */
  declareParts(names, parts, byRef, bindConst, ro, loopVar) {
    return names.map((n, i) => {
      const p = parts[i];
      const isConst = bindConst || p.keyConst || ro;
      const type = byRef ? ref(p.type, isConst) : p.type;
      this.copyUnsupported(p.type, n, '構造化束縛で値として受け取ること');
      const b = { kind: 'var', type, name: n.name, loc: n.loc, local: true, isConst: !byRef && isConst, bindPart: true };
      if (loopVar) b.loopVar = true;
      if (loopVar) n.binding = b;   // 宣言の名前（ADR-035）には付けない（使わない名前の注意で、名前を並べた所を「読んだ」と数えない）
      this.declare(n.name, b, n);
      return b;
    });
  }

  /**
   * 構造化束縛の宣言（auto [a, b] = p;・auto &[a, b] = p;・const auto &[a, b] = f();。ADR-035）。
   * auto なら値を写した隠れたオブジェクトの部分（名前は写し）、auto & なら初期化子のオブジェクトの部分を指す参照。
   * const auto & に一時的な値を渡すと、隠れたオブジェクトに写して、その部分を指す
   */
  bindingDecl(d) {
    const names = d.bindNames;
    const at = { loc: d.id.loc };
    let t = this.expr(d.init);
    if (isRef(t)) t = t.to;
    if (d.bindRef && !d.bindConst && !d.init.lvalue) {
      throw this.error(`${this.sourceOf(d.init)} は一時的な値なので、auto & の構造化束縛では受け取れません（auto か const auto & にします）`, d.init,
        `cannot bind non-const lvalue reference of type '${gppFull(t)}&' to an rvalue of type '${gppFull(t)}'`);
    }
    const parts = this.decomposeParts(names, t, at);
    const ro = d.bindRef && d.init.lvalue && !!this.readOnly(d.init);
    d.elemType = t;
    d.bindParts = parts;
    d.bindInPlace = d.bindRef && !!d.init.lvalue;   // 初期化子のオブジェクトそのものの部分を指す（でなければ写した隠れたオブジェクト）
    d.bindings = this.declareParts(names, parts, d.bindRef, d.bindConst, ro, false);
  }

  /** 構造化束縛で分ける部分（map の pair・構造体のフィールド・配列の要素）。名前の数が合わなければ g++ と同じ誤り（ADR-029） */
  decomposeParts(names, elem, at) {
    const notDecomposable = () => this.error(`${typeName(elem)} の要素は [ ] で分けられません（分けられるのは構造体・map の要素・配列です）`, at,
      `cannot decompose non-array non-class type '${gppTypeName(elem)}'`);
    let parts;
    if (isArray(elem)) parts = Array.from({ length: elem.length }, (_, i) => ({ index: i, type: elem.of }));
    else if (isStruct(elem)) {
      if (elem.fields.some(f => (f.owner && f.owner !== elem) || (elem.cls?.access.get(f.name) ?? 'public') !== 'public')) {
        throw this.unsupportedError('基底クラス・public でないフィールドのあるクラスの構造化束縛', at, 'structured bindings of classes with base classes or non-public members');
      }
      const isPair = isMapPair(elem);
      parts = elem.fields.map((f, i) => ({ field: f, type: f.type, keyConst: isPair && i === 0 }));
    } else throw notDecomposable();
    if (names.length !== parts.length) {
      throw this.error(`[ ] の名前は ${parts.length} 個にします（${typeName(elem)} の要素は ${parts.length} 個に分かれます）`, at,
        names.length < parts.length ? `only ${names.length} name${names.length === 1 ? '' : 's'} provided for structured binding` : `${names.length} names provided for structured binding`);
    }
    return parts;
  }

  cond(e) {
    let t = this.rvalue(e);
    if (this.convertClass(e, T.bool, 'context', e)) t = e.ctype;   // if (m)：explicit operator bool も使う（ADR-015）
    this.sequence(e);
    if (isStream(t)) return;   // while (cin >> x)：ストリームが失敗していなければ真（ADR-009）
    if (isOwningSmart(t)) return;   // if (p)：指す先があれば真（ADR-046）
    if (isSmart(t)) throw this.error(`weak_ptr はそのまま条件にできません（!${this.sourceOf(e)}.expired() か ${this.sourceOf(e)}.lock() を使います）`, e, `could not convert '${this.sourceOf(e)}' from '${gppTypeName(t)}' to 'bool'`);
    if (!isScalar(t)) throw this.error('条件には数かポインタを書きます', e, 'used struct type value where scalar is required');
  }

  /**
   * 順序の決まっていない書き換え（未定義動作）を見つける：1 つの式の中で、同じ変数を 2 回書き換える・書き換えと別の読み出しを
   * 順序を決めずに行う（i = i++ + 1・i++ + i・a[i] = i++・f(i++, i)）。gcc の -Wsequence-point と同じ考え方で、
   * 名前の変数だけを調べる（ポインタを通した書き換えは調べない）。&&・||・?:・, は左を先に評価するので、その前後は調べない。
   * 本物の gcc は -Wall の警告（operation on 'i' may be undefined）だけで通す（ADR-004。tests/sequence.test.js）
   */
  sequence(full) {
    const none = () => ({ r: new Set(), w: new Set() });
    const union = (...xs) => {
      const o = none();
      for (const x of xs) { x.r.forEach(n => o.r.add(n)); x.w.forEach(n => o.w.add(n)); }
      return o;
    };
    const conflict = (name, at) => this.error(
      `1 つの式の中で、変数 ${name} の書き換えと、${name} のほかの読み書きの順序が決まっていません（C ではどちらが先かが決まっていないので、結果が決まりません。2 つの文に分けます）`,
      at, `operation on '${name}' may be undefined`);
    /** 順序の決まっていない 2 つの部分を合わせる */
    const unseq = (at, ...parts) => {
      for (let i = 0; i < parts.length; i++) {
        for (let j = 0; j < parts.length; j++) {
          if (i === j) continue;
          for (const n of parts[i].w) if (parts[j].w.has(n) || parts[j].r.has(n)) throw conflict(n, at);
        }
      }
      return union(...parts);
    };
    const isVar = (e) => e.type === 'Identifier' && e.lvalue;
    /** 左辺値の式のうち、場所を決めるために評価する部分（a[i] の a と i。x 自身は読まない） */
    const place = (e) => {
      if (isVar(e)) return none();
      if (e.type === 'MemberExpression') {
        if (e.computed) return unseq(e, val(e.object), val(e.property));
        return e.arrow ? val(e.object) : place(e.object);
      }
      if (e.type === 'UnaryExpression' && e.operator === '*') return val(e.argument);
      return val(e);
    };
    /** 書き換え（代入・++）：場所の部分と、右辺と、自分の書き込み */
    const write = (e, target, rhs) => {
      const parts = unseq(e, place(target), rhs);
      if (isVar(target)) {
        if (parts.w.has(target.name)) throw conflict(target.name, e);
        parts.w.add(target.name);
      }
      return parts;
    };
    const val = (e) => {
      switch (e.type) {
        case 'Identifier': return isVar(e) ? { r: new Set([e.name]), w: new Set() } : none();
        case 'Literal': case 'SizeofExpression': return none();
        case 'UnaryExpression': return e.operator === '&' ? place(e.argument) : val(e.argument);
        case 'UpdateExpression': return write(e, e.argument, none());
        case 'AssignmentExpression': return write(e, e.left, val(e.right));
        // ストリームの << と >> は、C++17 から左から順（cout << i++ << i は決まっている）
        case 'BinaryExpression': return e.stream ? union(val(e.left), val(e.right)) : unseq(e, val(e.left), val(e.right));
        case 'MemberExpression': return e.computed ? unseq(e, val(e.object), val(e.property)) : val(e.object);
        case 'CastExpression': return val(e.argument);
        case 'LogicalExpression': return union(val(e.left), val(e.right));
        case 'SequenceExpression': return union(...e.expressions.map(val));
        case 'ConditionalExpression': return union(val(e.test), val(e.consequent), val(e.alternate));
        case 'CallExpression': return unseq(e, val(e.callee), ...e.arguments.map(val));
      }
      return none();
    };
    val(full);
  }

  /** printf・sprintf・scanf などの書式が文字列リテラルなら、引数の型と照らし合わせる（format-spec.js） */
  formatArgs(e, ff) {
    const fmt = e.arguments[ff.fmt];
    const rest = e.arguments.slice(ff.fmt + 1);
    const orig = rest.map(a => decay(a.ctype));
    const types = ff.kind === 'printf' ? orig.map(defaultPromotion) : orig;
    const issue = formatIssue(e.callee.builtin, fmt.value, types, rest, orig);
    if (issue) throw this.error(issue.ja, fmt, issue.en);
  }

  /** 値として使う式の型（配列・関数は decay した型） */
  rvalue(e) {
    return decay(this.expr(e));
  }

  /**
   * 型 from の値を、型 to に（代入・初期化・引数・戻り値で）変換できるか。
   * 型の違うポインタ・ポインタと整数の間は、gcc 13 は警告だけで通すが、gcc 14 からはエラー（-Wincompatible-pointer-types・
   * -Wint-conversion）。エンジンも止め、gcc の文面にする（ADR-004 の追記、Phase 2）
   * @param {{ index: number, fn: string }} [arg] 引数のとき：何番目か（1 から）と関数の名前
   */
  convertible(e, to, at, what, arg, toConst) {
    // 文字列のストリームは写せない（ADR-052）：f(ss)（値の引数）・return ss;・a = b
    if (isStream(to) && to.sstream && isStream(decay(e.ctype ?? this.expr(e)))) {
      throw this.error(`${typeName(to)} は写せません（${this.sourceOf(e)} をもう 1 つ作ることはできません。関数には参照 ${typeName(to)} & で渡します）`, e, sstreamDeleted(to, what === 'assign'));
    }
    // thread・mutex・lock は写せない（ADR-048）：ts.push_back(t)・f(t)（値の引数）
    if (isSyncType(to) && !isAtomic(to) && e.lvalue && sameType(e.ctype ?? this.expr(e), to)) {
      throw this.error(`${typeName(to)} は写せません（${this.sourceOf(e)} をもう 1 つ作ることはできません${['thread', 'future', 'promise'].includes(to.kind) ? '。移すときは std::move を使います' : ''}）`, e, syncCopyText(to));
    }
    // void の関数の結果を値として使う（gcc・g++ の文面。ADR-039 で見つけた。これまでは incompatible types … from type 'void'）
    if (isVoid(decay(e.ctype ?? this.expr(e))) && !isVoid(to)) {
      throw this.error('void の関数の結果（値を返さない関数の呼び出し）は、値として使えません', e, what === 'arg' ? 'invalid use of void expression' : 'void value not ignored as it ought to be');
    }
    // クラスの値 → 数（型変換の演算子。ADR-015）：operator int() の呼び出しにしてから、ふつうに変換する
    if (isArith(to) && this.convertClass(e, to, 'implicit', at)) return this.convertible(e, to, at, what, arg, toConst);
    // 多重定義した関数の名前（twice・&twice）を関数へのポインタに入れる：型の合うものを選ぶ（g++ と同じ。Phase 6a）
    const fnRef = e.type === 'UnaryExpression' && e.operator === '&' ? e.argument : e;
    if (fnRef.type === 'Identifier' && fnRef.overloadSet && isPointer(to) && isFunc(to.to)) {
      const ov = fnRef.overloadSet.find(o => sameType(o.type, to.to));
      if (!ov) {
        throw this.error(`多重定義した関数 ${fnRef.name} の中に、${typeName(to.to)} の型のものがありません`, at,
          `no matches converting function '${fnRef.name}' to type '${gppTypeName(to)}'`);
      }
      fnRef.fnKey = ov.key;
      fnRef.ctype = ov.type;
      if (e !== fnRef) e.ctype = ptr(ov.type);
      return;
    }
    const from = decay(e.ctype);
    if (e.type === 'CallExpression' && e.callee?.cppFunc === 'move') e.moveConsume = true;   // std::move(x) を値で受け取る：x から移す（ADR-046）
    if (isSmart(to) || isSmart(from)) return this.smartConvertible(e, from, to, at, what);   // ADR-046
    if ((isSyncType(to) || isDuration(to)) && sameType(from, to)) return;   // thread(f) の一時的な値・時間（ADR-048）
    if (to.kind === 'pthread' || from.kind === 'pthread') {   // C の pthread_t（ADR-048 段階 3）：pthread_t どうしだけ
      if (sameType(from, to)) return;
      if (to.kind === 'pthread' && isPointer(from)) {   // pthread_join(&t, NULL)：gcc 14 はエラー（13 は警告）
        throw this.error(`pthread_t には ${this.sourceOf(e)} のようなアドレスでなく、pthread_t の変数そのもの（& を付けない）を渡します`, at,
          what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}' makes integer from pointer without a cast` : 'initialization of \'pthread_t\' {aka \'long unsigned int\'} from \'' + gccTypeName(from) + '\' makes integer from pointer without a cast');
      }
      // glibc の pthread_t は unsigned long なので gcc は通すが、数として使うのは glibc でだけ動く書き方
      throw this.unsupportedError(`pthread_t と数（${typeName(to.kind === 'pthread' ? from : to)}）の受け渡し（pthread_t は pthread_create が作るスレッドの印です）`, at, 'converting between pthread_t and a number');
    }
    if (isDuration(to) && isDuration(from) && from.ms >= to.ms) return;   // 2s を milliseconds に（細かい単位へ）
    if (this.ast.lang === 'c' && (from.c || to.c || isAtomic(from) || isAtomic(to))) {   // C の pthread_mutex_t・pthread_cond_t・_Atomic（段階 3）
      if (isAtomic(from) && !isSyncType(to)) return this.convertible({ ...e, ctype: from.of }, to, at, what, arg, toConst);   // atomic_int n を int として読む
      if (isAtomic(to) && !isSyncType(from)) return this.convertible(e, to.of, at, what, arg, toConst);
      const hint = from.c && isPointer(to) && sameType(to.to, from) ? `（アドレス &${this.sourceOf(e)} を渡します）` : '';
      throw this.error(`${typeName(from)} の値は ${typeName(to)} に${what === 'arg' ? '渡せません' : '入れられません'}${hint}`, at,
        what === 'arg' ? `incompatible type for argument ${arg.index} of '${arg.fn}'` : `incompatible types when ${what === 'init' ? 'initializing' : what === 'return' ? 'returning' : 'assigning to'} type '${gccTypeName(to)}'`);
    }
    if (isSyncType(to) || isDuration(to) || isSyncType(from) || isDuration(from)) {
      const scalarTo = !isSyncType(to) && !isDuration(to) && !isStruct(to);   // int x = d;（g++ は cannot convert）
      throw this.error(`${typeName(from)} の値は ${typeName(to)} に${what === 'arg' ? '渡せません' : '入れられません'}${isDuration(from) && scalarTo ? `（数は ${this.sourceOf(e)}.count() で取り出します）` : ''}`, at,
        scalarTo ? `cannot convert ${syncQuoted(from)} to '${gppTypeName(to)}'${{ init: ' in initialization', assign: ' in assignment', return: ' in return', arg: '' }[what] ?? ''}`
          : `conversion from ${syncQuoted(from)} to non-scalar type ${syncQuoted(to)} requested`);
    }
    if (isClosure(to) && to === from) return;   // ラムダ式の値（auto f = [](…){…};・auto g = f;）
    if (isClosure(from)) {
      const err = this.error('ラムダ式の値は、auto の変数に入れるか、sort に渡して使います（関数へのポインタ・ほかの型には、まだ入れられません）', at,
        `cannot convert '${gppTypeName(from)}' to '${gppTypeName(to)}'`);
      err.unsupported = true;
      throw err;
    }
    // イテレーター（ADR-038）：同じコンテナの型のもの。iterator は const_iterator に入れられる（逆はできない）
    if (isIter(to) || isIter(from)) {
      if (isIter(to) && isIter(from) && sameType(to.cont, from.cont) && (to.isConst || !from.isConst)) return;
      const say = `${typeName(from)} の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません`;
      if (isIter(to) && isIter(from) && from.random && sameType(to.cont, from.cont)) {   // const_iterator → iterator：g++ はテンプレートの違うところだけを書く
        throw this.error(say, at, `conversion from '__normal_iterator<const ${gppFull(from.to)}*,[...]>' to non-scalar type '__normal_iterator<${gppFull(to.to)}*,[...]>' requested`);
      }
      if (isIter(from) && !isIter(to) && !isStruct(to)) {
        throw this.error(say, at, `cannot convert ${gppQuoted(from)} to '${gppTypeName(to)}'${{ init: ' in initialization', assign: ' in assignment', return: ' in return' }[what] ?? ''}`);
      }
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません`, at,
        `conversion from '${gppTypeName(from)}' to non-scalar type '${gppTypeName(to)}' requested`);
    }
    // std::string（ADR-009 の追記 5a）：string・char *（文字列リテラル）から作れる。string からほかの型へは変換できない
    if (isExc(to) && isExc(from) && (from === to)) return;
    if (isVector(to) || isVector(from) || isMap(to) || isMap(from)) {
      if (sameType(to, from) && e.lvalue && isVector(to) && !e.moveConsume) this.smartVectorCopy(to, at);   // unique_ptr の vector は写せない（ADR-046）
      if (sameType(to, from)) return;
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません`, at,
        `conversion from '${gppTypeName(from)}' to non-scalar type '${gppTypeName(to)}' requested`);
    }
    if (isStringType(to) || isStringType(from)) {
      if (isStringType(to) && (isStringType(from) || strLike(from))) return;
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません`, at,
        isStringType(to) ? `conversion from ${isStream(from) && from.sstream ? gppStreamQuoted(from) : `'${gppTypeName(from)}'`} to non-scalar type 'std::string' {aka 'std::__cxx11::basic_string<char>'} requested`
          : `cannot convert 'std::string' {aka 'std::__cxx11::basic_string<char>'} to '${gppTypeName(to)}'${what === 'init' ? ' in initialization' : what === 'assign' ? ' in assignment' : ''}`);
    }
    if (isArray(e.ctype) && !e.isString) e.showDecayed = true;   // 先頭の要素へのポインタとして見せる（ADR-006）
    // const を指すポインタを、const を指さないポインタに入れる（ADR-027）：g++ はエラー、gcc は警告（エンジンは止める）。
    // 入れる先の const は宣言から分かるときだけ渡される（toConst が false）。分からない所（vector の要素など）は確かめない
    if (toConst === false && isPointer(to) && isPointer(from) && !isFunc(to.to) && !isPointer(to.to)
      && (isVoid(to.to) || sameType(to.to, from.to) || (isStruct(to.to) && isBaseOf(to.to, from.to))) && this.pointeeConst(e)) {
      const how = { init: '入れる', assign: '入れる', arg: '渡す', return: '返す' }[what];
      throw this.error(`${this.sourceOf(e)} は const を指すポインタなので、const の付いていない ${typeName(to)} に${how}ことはできません（指す先を書き換えられてしまいます。const ${typeName(to)} にします）`, at,
        this.ast.lang === 'cpp' ? `invalid conversion from 'const ${gppTypeName(isVoid(to.to) ? to : from)}' to '${gppTypeName(to)}' [-fpermissive]`
          : `${what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}'` : { init: 'initialization', assign: 'assignment', return: 'return' }[what]} discards 'const' qualifier from pointer target type`);
    }
    if (isPointer(to) && isPointer(from) && isVoid(from.to) && !isVoid(to.to) && this.ast.lang === 'cpp') {
      // C++ では void * から別のポインタへは、暗黙に変換できない（(int *)malloc(…) と書く。ADR-009 の追記 5a）
      throw this.error(`void * の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません（C++ では (${typeName(to)})malloc(…) のように型を書きます。new を使うこともできます）`, at,
        `invalid conversion from 'void*' to '${gppTypeName(to)}' [-fpermissive]`);
    }
    if (isPointer(to) && isPointer(from) && isVoid(from.to)) {
      // void * → T *：malloc などの戻り値なら、確保する領域の型にする（memory.js）
      let c = e;
      while (c.type === 'CastExpression') c = c.argument;
      if (c.type === 'CallExpression' && c.callee.type === 'Identifier' && ALLOCATORS.has(c.callee.name)) c.allocType = to.to;
      return;
    }
    if (isArith(to) && isArith(from)) return;
    if (this.ast.lang === 'cpp' && isStruct(from) && !isStruct(to)) {
      // C++ のクラスの値 → 数・ポインタ（型変換の演算子がない・explicit しかない。ADR-015）：g++ の cannot convert の文面
      const ex = isArith(to) && from.cls ? this.conversions(from).find(c => c.explicit) : null;
      const hint = ex ? `（${ex.name} は explicit なので、static_cast<${typeName(ex.type).replace(/\b_Bool\b/, 'bool')}>(…) と書いて変換します${ex.type === T.bool ? '。if などの条件にはそのまま書けます' : ''}）`
        : isArith(to) ? `（クラスに operator ${typeName(to).replace(/\b_Bool\b/, 'bool')}() を書くと、変換できます）` : '';
      const where = { init: ' in initialization', return: ' in return', assign: ' in assignment' }[what] ?? '';
      throw this.error(`${typeName(from)} の値を ${typeName(to).replace(/\b_Bool\b/, 'bool')} に変換できません${hint}`, at, `cannot convert '${gppTypeName(from)}' to '${gppTypeName(to)}'${where}`);
    }
    if (isPointer(to) && isPointer(from) && (isVoid(to.to) || sameType(to, from))) return;
    if (isPointer(to) && isPointer(from) && isStruct(to.to) && isBaseOf(to.to, from.to)) return;   // 派生クラスへのポインタ → 基底クラスへのポインタ（Phase 7）
    if (isPointer(to) && isInteger(from) && isNullConstant(e)) return;
    if (to === T.bool && isPointer(from)) return;
    if (isPair(to) && isPair(from) && from !== to) {
      // pair<A, B> → pair<C, D>（make_pair("a", 1) を pair<string, int> に・map の要素を pair に）：要素ごとに変換できるとき（ADR-033）
      if (!this.pairConvertible(from, to, at)) {
        const [df, dt] = pairDiff(from, to);
        throw this.error(`${typeName(from)} の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません（first・second の型が合いません）`, at,
          what === 'return' ? `could not convert from '${df}' to '${dt}'` : `conversion from '${df}' to non-scalar type '${dt}' requested`);
      }
      // 値を写す所（初期化・代入・push_back など）が型の違いを知らなくてよいよう、この式を「pair の変換」で包む
      const inner = { ...e };
      for (const k of Object.keys(e)) delete e[k];
      Object.assign(e, { type: 'PairConvert', argument: inner, ctype: to, loc: inner.loc, range: inner.range });
      return;
    }
    if (isPair(to) && !isPair(from)) {
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません（pair は {first, second} か make_pair(first, second) で作ります）`, at,
        `conversion from '${gppFull(from)}' to non-scalar type '${gppFull(to)}' requested`);
    }
    if (isStruct(to) && (from === to || isBaseOf(to, from))) return;   // 派生クラスの値 → 基底クラス（基底クラスの部分だけを写す。Phase 7）
    const g = (t) => `'${gccTypeName(t)}'`;
    const verb = { init: '初期化', return: 'return', arg: '引数に渡すこと', assign: '代入' }[what];
    const head = { init: `initialization of ${g(to)} from`, assign: `assignment to ${g(to)} from` }[what];
    const intPtr = isPointer(to) && isInteger(from) ? 'pointer from integer' : isInteger(to) && isPointer(from) ? 'integer from pointer' : null;
    if (isPointer(to) && isPointer(from) && isFunc(to.to) && isFunc(from.to)) {
      // 関数へのポインタ（Phase 6a）：関数の型（戻り値と引数の型）が違う。qsort・bsearch には比べ方の関数の書き方を添える
      const hint = what === 'arg' && ['qsort', 'bsearch'].includes(arg.fn)
        ? `。${arg.fn} に渡す比べ方の関数は int 名前(const void *a, const void *b) と書き、関数の中で (const int *)a のように指す先の型を付けます`
        : what === 'arg' && arg.fn === 'pthread_create' ? '。pthread_create に渡す関数は void *名前(void *arg) と書き、値を返さないときは return NULL; とします（ADR-048 段階 3）' : '';
      throw this.error(`関数の型が合いません（${typeName(from.to)} の関数を、${typeName(to.to)} の関数へのポインタとして使っています${hint}）`, at,
        what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}' from incompatible pointer type`
          : what === 'return' ? `returning ${g(from)} from a function with incompatible return type ${g(to)}`
            : `${head} incompatible pointer type ${g(from)}`);
    }
    // C++：g++ の文面（ポインタと整数は -fpermissive の誤り、指す先の違うポインタは cannot convert。ADR-039 で見つけた。これまでは gcc の文面だった）
    const cppEn = this.ast.lang !== 'cpp' ? null
      : intPtr ? `invalid conversion from '${e.type === 'Literal' && e.isString ? 'const ' : ''}${gppTypeName(from)}' to '${gppTypeName(to)}' [-fpermissive]`   // 文字列リテラルは const char*
        : isPointer(to) && isPointer(from) ? `cannot convert '${gppTypeName(from)}' to '${gppTypeName(to)}'${{ init: ' in initialization', assign: ' in assignment', return: ' in return', arg: '' }[what]}` : null;
    if (isPointer(to) && isPointer(from)) {
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${verb === 'return' ? 'して返すこと' : verb}はできません（指す先の型が違います）`, at,
        cppEn ?? (what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}' from incompatible pointer type`
          : what === 'return' ? `returning ${g(from)} from a function with incompatible return type ${g(to)}`
            : `${head} incompatible pointer type ${g(from)}`));
    }
    if (intPtr) {
      const hint = isPointer(to) ? '（アドレスを入れるには & を付けます）' : '（指す先の値を使うには * を付けます）';
      throw this.error(`${typeName(from)} の値を ${typeName(to)} に${verb === 'return' ? 'して返すこと' : verb}はできません${hint}`, at,
        cppEn ?? (what === 'arg' ? `passing argument ${arg.index} of '${arg.fn}' makes ${intPtr} without a cast`
          : what === 'return' ? `returning ${g(from)} from a function with return type ${g(to)} makes ${intPtr} without a cast`
            : `${head} ${g(from)} makes ${intPtr} without a cast`));
    }
    throw this.error(`${typeName(from)} の値を ${typeName(to)} に${verb === 'return' ? 'して返すこと' : verb}はできません`, at,
      what === 'arg' ? `incompatible type for argument ${arg.index} of '${arg.fn}'` : `incompatible types when ${what === 'return' ? 'returning' : what === 'init' ? 'initializing' : 'assigning to'} type ${g(to)} from type ${g(from)}`);
  }

  /**
   * pair の比べる演算（p < q・p == q。ADR-033）：同じ型の pair どうしで、first・second がそれぞれ比べられる（数・文字列・pair）とき。
   * 比べ方は <utility> の定義どおり（first で比べ、等しければ second）
   */
  pairCompare(e, a, b) {
    const op = e.operator;
    if (sameType(a, b) && !pairComparable(a)) throw this.unsupportedError('first・second が数・文字列・pair でない pair の比べ', e, `comparison of '${gppFull(a)}'`);
    if (!sameType(a, b)) {
      throw this.error(`${typeName(a)} と ${typeName(b)} は ${op} で比べられません（比べられるのは、first・second が数か文字列の、同じ型の pair どうしです）`, e,
        `no match for 'operator${op}' (operand types are '${gppFull(a)}' and '${gppFull(b)}')`);
    }
    e.pairCompare = true;
    return T.bool;
  }

  /** make_pair(a, b)（ADR-033）：first・second の型は a・b の型（文字列リテラル・配列は先頭を指すポインタ）。pair を作る式にする */
  makePair(e) {
    if (e.arguments.length !== 2) {
      throw this.error('make_pair には値を 2 つ（first と second）渡します', e, `no matching function for call to 'make_pair(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    }
    const ts = e.arguments.map(a => {
      const t = decay(this.rvalue(a));
      if (isClosure(t) || isStream(t) || isExc(t)) throw this.unsupportedError(`make_pair に ${typeName(t)} の値を渡すこと`, a, `make_pair with a value of type '${gppTypeName(t)}'`);
      return t;
    });
    const pt = pairType(ts[0], ts[1]);
    // 呼び出しの節を「pair を作る式」（集成体の初期化と同じ）にする。実行は ConstructExpression の aggregate
    Object.assign(e, { type: 'ConstructExpression', ctype: pt, args: e.arguments, brace: false, aggregate: true, makePair: true });
    return pt;
  }

  /**
   * 式の中の { … }（return {1, 2};・p = {1, 2};・f({1, 2})・v.push_back({1, 2})。C++ のコピーリスト初期化。ADR-033）：
   * 入れる先の型 t がクラス・構造体・pair・vector・map・string なら、その型を作る式（ConstructExpression）にする。数・ポインタは { x } の x にする
   */
  braceExpr(e, t, how = 'arg') {
    if (!e?.initList || e.type !== 'ArrayExpression') return;
    if (isRef(t)) t = t.to;
    if (how === 'assign' && isPair(t) && e.elements.length !== 0 && e.elements.length !== 2) {   // p = {1}：g++ は代入の演算子が合わない、と書く
      throw this.error(`${typeName(t)} に入れる { } には、first と second の 2 つの値を書きます（${e.elements.length} 個書いています）`, e,
        `no match for 'operator=' (operand types are '${gppFull(t)}' and '<brace-enclosed initializer list>')`);
    }
    if (e.elements.some(x => x.designator)) throw this.unsupportedError('式の中の { … } に .名前 = を書くこと', e, 'designated initializers in a braced expression');
    if (isStruct(t) || isVector(t) || isMap(t) || isStringType(t)) {
      const args = e.elements;
      delete e.elements; delete e.initList;
      Object.assign(e, { type: 'ConstructExpression', ctype: t, args, brace: true, braceExpr: true });
      return;
    }
    if ((isArith(t) || isPointer(t)) && e.elements.length <= 1) {   // { x } は x、{} は 0（値の初期化）
      const inner = e.elements[0] ?? { type: 'Literal', value: 0, raw: '0', ctype: T.int, loc: e.loc, range: e.range };
      for (const k of Object.keys(e)) delete e[k];
      Object.assign(e, inner);
      return;
    }
    if (isArith(t) || isPointer(t)) {   // k = {1, 2};：数・ポインタには値を 1 つだけ
      throw this.error(`${typeName(t)} の値を作る { } には、値を 1 つだけ書きます（${e.elements.length} 個書いています）`, e,
        `cannot convert '<brace-enclosed initializer list>' to '${gppTypeName(t)}'${{ assign: ' in assignment', return: ' in return' }[how] ?? ''}`);
    }
    throw this.unsupportedError(`${typeName(t)} の値を { … } で書くこと`, e, `a braced initializer list of type '${gppTypeName(t)}'`);
  }

  /**
   * v.emplace_back(引数)（ADR-033）：引数から要素を作って後ろに足す（v.push_back(要素の型(引数)) と同じ。ただし一時的な値を作らないので、
   * デストラクタは呼ばれない）。pair は (first, second)、クラスはコンストラクタ、vector・string は ( ) の作り方、数は値 1 つ（なければ 0）
   */
  emplaceBack(e, vt, front = false) {
    const elem = vt.of;
    const ename = isAdapter(vt) ? 'emplace' : front ? 'emplace_front' : 'emplace_back';   // emplace_front は deque（ADR-043）
    if (this.readOnly(e.callee.object)) throw this.discardsError(e.callee.object, ename, e);
    let arg;
    // 同じ型の値 1 つ（v.emplace_back(Node{1, 2})・pq.emplace(n)）は、その値を写す（コンストラクタのない構造体でも通る。ADR-036 で見つけた）
    const same = e.arguments.length === 1 && isStruct(elem) && !e.arguments[0].initList && sameType(decay(this.rvalue(e.arguments[0])), elem);
    if (same) arg = e.arguments[0];
    else if (isThreadType(elem)) arg = { type: 'ConstructExpression', ctype: elem, args: e.arguments, brace: false, emplaced: true, loc: e.loc, range: e.range };   // ts.emplace_back(f, i)（ADR-048）
    else if (isStruct(elem) || isVector(elem) || isMap(elem) || isStringType(elem)) {
      if (isStruct(elem) && !isPair(elem) && !this.ctorsOf(elem) && e.arguments.length) {
        // g++ の最初のエラーは標準ライブラリの中（new_allocator.h）で、文面は C++17 の ( ) では集成体を作れないこと
        throw this.error(`${typeName(elem)} にはコンストラクタがないので、${ename} に値を並べて渡すことはできません（${isAdapter(vt) ? (vt.adapter === 'set' ? 'insert' : 'push') : front ? 'push_front' : 'push_back'}({…}) と書きます）`, e,
          'new initializer expression list treated as compound expression [-fpermissive]');
      }
      arg = { type: 'ConstructExpression', ctype: elem, args: e.arguments, brace: false, emplaced: true, loc: e.loc, range: e.range };
    } else if (e.arguments.length <= 1) {
      arg = e.arguments[0] ?? { type: 'Literal', value: 0, raw: '0', ctype: T.int, loc: e.loc, range: e.range, isNullptr: isSmart(elem) };
      if (isSmart(elem)) arg.smartDirect = true;   // v.emplace_back(new T)（ADR-046）：直接の初期化
    } else {
      throw this.error(`${typeName(elem)} の要素を作る値は 1 つです`, e, `expression list treated as compound expression in functional cast [-fpermissive]`);
    }
    e.arguments = [arg];
    this.initializer(arg, elem, e);
    if (arg.type === 'ConstructExpression' || (ownsDtor(elem) && arg.type === 'CallExpression')) arg.prvalueConsumed = true;
    if (isAdapter(vt)) {   // q.emplace(…)・s.emplace(…)：push・insert と同じ（ADR-034）
      e.adapterMethod = vt.adapter === 'set' ? 'insert' : 'push';
      e.emplace = true;
      return T.void;
    }
    e.vectorMethod = front ? 'push_front' : 'push_back';
    e.emplace = true;
    return T.void;
  }

  /** pair<A, B> の値を pair<C, D> に変換できるか（first・second をそれぞれ変換できる。ADR-033） */
  pairConvertible(from, to, at) {
    return from.fields.every((f, i) => {
      const probe = { type: 'Identifier', name: f.name, ctype: f.type, lvalue: true, loc: at.loc, range: at.range };
      try { this.convertible(probe, to.fields[i].type, at, 'init'); return true; } catch (err) { if (err instanceof CCompileError) return false; throw err; }
    });
  }

  /** pair を作る値の数が 0・2 でない（pair<int, int> p(1, 2, 3)・p = {1}。ADR-033） */
  pairArgsError(type, args, paren, at) {
    const ts = args.map(a => gppTypeName(decay(this.expr(a))));
    return this.error(`${typeName(type)} を作る値は、first と second の 2 つにします（${args.length} 個書いています）`, at,
      paren ? `no matching function for call to '${gppFull(type)}::pair(${ts.join(', ')})'`
        : `could not convert '{${args.map(a => this.sourceOf(a)).join(', ')}}' from '<brace-enclosed initializer list>' to '${gppFull(type)}'`);
  }

  lvalue(e, op, rhs = null) {
    this.expr(e);
    if (e.type === 'Identifier' && e.binding?.capture && !e.binding.capture.byRef) {
      throw this.error(`${e.name} は値でキャプチャした変数なので、書き換えられません（書き換えるには [&${e.name}] でキャプチャします）`, e,
        `${op === '++' || op === '--' ? `${op === '++' ? 'increment' : 'decrement'} of` : 'assignment of'} read-only variable '${e.name}'`);
    }
    // const の変数・引数・参照・オブジェクトのフィールド・配列の要素には、代入も ++・-- もできない（gcc・g++ と同じ文面。ADR-024）
    const ro = e.lvalue && this.readOnly(e);
    const t = e.ctype;
    if (ro && this.ast.lang === 'cpp' && (op !== '++' && op !== '--') && (isStringType(t) || isVector(t) || isMap(t) || (isStruct(t) && t.cls))) {
      // const の string・vector・map・クラスのオブジェクトへの代入（ADR-025）：g++ は代入の演算子の呼び出しとして書く
      const user = isStruct(t) && this.methodOwner(t, `operator${op}`);
      if (!user) {   // 書いた operator= などは operatorCall が見る
        if (isStringType(t) || (isStruct(t) && op !== '=')) {
          throw this.error(`${ro.ja}なので、${op} で書き換えることはできません`, e,
            `no match for 'operator${op}' (operand types are ${this.constQuoted(e)} and ${this.operandQuoted(rhs)})`);
        }
        throw this.discardsError(e, op, e);
      }
    } else if (ro && this.ast.lang === 'cpp' && isStruct(t) && t.cls && this.methodOwner(t, `operator${op}`)) {
      // ++c（operator++）：operatorCall が見る
    } else if (ro) {
      const verb = op === '++' ? 'increment' : op === '--' ? 'decrement' : 'assignment';
      const ja = op === '++' || op === '--' ? `${op} で書き換えること` : '代入すること';
      throw this.error(`${ro.ja}なので、${ja}はできません`, e,
        ro.member ? `${verb} of member '${ro.name}' in read-only object` : `${verb} of read-only ${ro.what} '${ro.name}'`);
    }
    if (e.ctype === T.valist) throw this.error('va_list の変数には代入できません（写すには va_copy(写す先, 元) を使います）', e, this.ast.lang === 'cpp' ? 'invalid array assignment' : 'assignment to expression with array type');
    if (!e.lvalue || isArray(e.ctype) || isFunc(e.ctype)) {
      const what = isArray(e.ctype) ? '配列そのものには代入できません（要素に 1 つずつ代入するか、strcpy などを使います）' : '左辺には変数・配列の要素など、値を入れられる場所を書きます';
      const gcc = isArray(e.ctype) ? `assignment to expression with array type` : op === '=' ? 'lvalue required as left operand of assignment' : op === '++' || op === '--' ? `lvalue required as ${op === '++' ? 'increment' : 'decrement'} operand` : 'lvalue required as left operand of assignment';
      throw this.error(what, e, gcc);
    }
    return e.ctype;
  }

  /**
   * 書き換えられない場所か（ADR-024）：const の変数・引数（ポインタの変数は除く。const int *p の const は指す先）、
   * const の参照、const のオブジェクトのフィールド（const のメンバー関数の中の自分のフィールドも）、その配列の要素。
   * { what, name, ja, member } か null。name は gcc（C）・g++（C++）の文面の書き方
   */
  readOnly(e) {
    const cpp = this.ast.lang === 'cpp';
    if (e.type === 'RangeTemp') return e.constRange;   // 範囲 for の __range（const の範囲。ADR-039）
    if (e.type === 'Identifier') {
      if (e.thisField) {
        if (!this.fn?.constMethod) return null;
        const owner = e.thisField.owner ?? this.fn.owner;
        return { member: true, name: `${owner.tag}::${e.name}`, ja: `${e.name} は const のメンバー関数の中のフィールド（オブジェクトを書き換えない関数）` };
      }
      const b = e.binding;
      if (!b || b.kind !== 'var') return null;
      if (isRef(b.type)) return b.type.isConst ? { what: 'reference', name: e.name, ja: `${e.name} は const の参照` } : null;
      let t = b.type;
      while (isArray(t)) t = t.of;   // const char *names[3]：要素はポインタで、const はその指す先
      // const auto [a, b] = p; の名前：g++ は隠れたオブジェクトを指す参照として書く（ADR-035）
      if (b.bindPart && b.isConst) return { what: 'reference', name: e.name, ja: `${e.name} は const の構造化束縛の名前` };
      if (b.selfConst) return b.param ? { what: 'parameter', name: e.name, ja: `${e.name} は const の引数` } : { what: 'variable', name: e.name, ja: `${e.name} は const の変数` };   // int *const p（ADR-026）
      if (!b.isConst || isPointer(t)) return null;
      return b.param ? { what: 'parameter', name: e.name, ja: `${e.name} は const の引数` } : { what: 'variable', name: e.name, ja: `${e.name} は const の変数` };
    }
    // const の参照を返すメンバー関数・演算子の結果（b.get() = 3・*it = 3 の operator*() が const int & を返す。ADR-039 で見つけた）
    if ((e.method || e.opCall) && e.refConst) return { what: 'location', name: this.gccText(e), ja: `${this.sourceOf(e)} は const の参照を返す関数の結果` };
    if (e.type === 'CallExpression' && e.adapterMethod === 'top' && e.callee.object.ctype.adapter === 'priority_queue') {   // pq.top()：いつも const（ADR-034）
      return { what: 'location', name: this.gccText(e), ja: `${this.sourceOf(e)} は priority_queue の先頭（書き換えると並びの順が崩れるので const）` };
    }
    if (e.type === 'CallExpression') {   // v.at(0)・v.front()・s.back()・m.at(k)：const の vector・文字列・map の要素（ADR-025）
      const m = e.vectorMethod ?? e.stringMethod ?? e.mapMethod;
      if (!['at', 'front', 'back'].includes(m) || !this.readOnly(e.callee.object)) return null;
      return { what: 'location', name: this.gccText(e), ja: `${this.sourceOf(e)} は const の${e.mapMethod ? ' map の値' : e.stringMethod ? '文字列の文字' : ' vector の要素'}` };
    }
    if (e.type === 'UnaryExpression' && e.operator === '*' && e.iterDeref) {   // *it：set の要素・const_iterator の指す先（ADR-038）
      const it = decay(e.argument.ctype);
      return it.elemConst ? { what: 'location', name: `${this.sourceOf(e.argument)}.${gppTypeName(it)}::operator*()`, ja: `${this.sourceOf(e)} は ${it.cont.adapter === 'set' && !it.isConst ? 'set の要素（書き換えると並びの順が崩れるので const）' : 'const_iterator の指す先'}` } : null;
    }
    if (e.type === 'UnaryExpression' && e.operator === '*') {   // *p（const int *p の指す先。ADR-026）
      return this.pointeeConst(e.argument) ? { what: 'location', name: this.gccText(e), ja: `${this.sourceOf(e)} は const を指すポインタの先` } : null;
    }
    if (e.type !== 'MemberExpression') return null;
    if (e.computed && !e.vecIndex && !e.mapIndex && !e.stringIndex && isPointer(e.object.ctype) && !e.swapped) {   // p[i]（ADR-026）
      return this.pointeeConst(e.object) ? { what: 'location', name: this.gccText(e), ja: `${this.sourceOf(e)} は const を指すポインタの先` } : null;
    }
    if (e.computed && e.iterIndex) {   // it[n]：const_iterator の指す先（ADR-038）
      const it = decay(e.object.ctype);
      return it.elemConst ? { what: 'location', name: `${this.sourceOf(e.object)}.${gppTypeName(it)}::operator[](${this.sourceOf(e.property)})`, ja: `${this.sourceOf(e)} は const_iterator の指す先` } : null;
    }
    if (e.computed && (e.vecIndex || e.stringIndex)) {   // v[i]・s[i]：const の vector・文字列の要素（ADR-025）
      return this.readOnly(e.object) ? { what: 'location', name: this.gccText(e), ja: `${this.sourceOf(e)} は const の${e.stringIndex ? '文字列の文字' : ' vector の要素'}` } : null;
    }
    if (e.computed) {   // a[1]・p.a[1]：const の配列の要素（ポインタの指す先は、まだ見ない）
      if (e.mapIndex || e.swapped || !isArray(e.object.ctype)) return null;
      const r = this.readOnly(e.object);
      return r ? { what: 'location', name: this.gccText(e), ja: `${this.ast.source.slice(e.range[0], e.range[1])} は const の配列の要素` } : null;
    }
    if (!e.field) return null;
    const owner = e.field.owner ?? (e.arrow ? decay(e.object.ctype).to : e.object.ctype);
    // map の要素の first（キー）は const（for (auto &p : m) の p.first = …。g++ はエラー。ADR-030）
    if (cpp && isMapPair(owner) && e.field.name === 'first') {
      const [k, v] = owner.fields.map(f => gppTypeName(f.type));
      return { what: 'member', name: `std::pair<const ${k}, ${v}>::first`, ja: `${this.sourceOf(e)} は map のキー` };
    }
    const name = cpp ? `${isPair(owner) ? gppFull(owner) : owner.tag}::${e.field.name}` : e.field.name;
    const ro = e.iterArrow ? decay(e.object.ctype).elemConst   // it->x：set の要素・const_iterator の指す先（ADR-038）
      : e.arrow ? (e.object.type === 'ThisExpression' && this.fn?.constMethod) || this.pointeeConst(e.object) : !!this.readOnly(e.object);
    return ro ? { member: true, name, ja: `${this.ast.source.slice(e.range[0], e.range[1])} は const のオブジェクトのフィールド` } : null;
  }

  /**
   * ポインタの値の式 x の、指す先の連なりの終わりが const か（ADR-026）：const int *p・const char *names[2]・const struct P *q・
   * フィールドの const char *name から、*・[ ]・+ でたどった式。const はいちばん奥の型に付く（const int **pp の *pp は const でない）
   */
  constBase(x) {
    switch (x.type) {
      case 'Identifier': {
        if (x.thisField) return !!x.thisField.isConst;
        const b = x.binding;
        return !!(b && b.kind === 'var' && b.isConst && !isRef(b.type));
      }
      case 'MemberExpression':
        if (x.computed) return !x.vecIndex && !x.mapIndex && !x.stringIndex && this.constBase(x.swapped ? x.property : x.object);
        return !!x.field?.isConst;
      case 'UnaryExpression':
        if (x.operator === '*') return this.constBase(x.argument);
        return x.operator === '&' && !!(x.argument.lvalue && this.readOnly(x.argument));
      case 'BinaryExpression':   // p + 1・p - 1（ポインタの値になる 2 項の演算は + と - だけ）
        return this.constBase(isPointer(decay(x.left.ctype)) ? x.left : x.right);
      case 'UpdateExpression': return this.constBase(x.argument);
      default: return false;
    }
  }

  /**
   * 代入の左辺の、指す先の const が宣言から分かるか（ADR-027）：分かれば true・false、分からなければ（vector・map の要素、
   * 関数の戻り値など）undefined。分からない所では const の付け外しを確かめない（止めすぎない）
   */
  knownConst(x) {
    const traceable = (y) => (y.type === 'Identifier' && y.binding?.kind === 'var' && !isRef(y.binding.type)) || !!y.thisField
      || (y.type === 'MemberExpression' && !y.computed && !!y.field)
      || (y.type === 'MemberExpression' && y.computed && !y.vecIndex && !y.mapIndex && !y.stringIndex && !y.swapped && traceable(y.object))
      || (y.type === 'UnaryExpression' && y.operator === '*' && traceable(y.argument));
    return traceable(x) ? this.constBase(x) : undefined;
  }

  /** 呼び出しの i 番目の引数の宣言が、const を指すか（ADR-027）。宣言の分からない呼び出し（関数へのポインタなど）は undefined */
  paramConst(e, i) {
    if (e.indirect || e.closureCall || e.callee.type !== 'Identifier') return undefined;
    if (e.callee.builtin) return (CONST_PARAMS[e.callee.builtin] ?? []).includes(i);
    const info = this.lookup(e.callee.name);
    if (info?.kind !== 'func') return undefined;
    const ps = info.overloads ? (info.overloads.length > 1 ? info.overloads.find(o => o.key === e.callee.fnKey) : info.overloads[0])?.params : info.node?.params ?? info.params;
    return ps?.[i] ? !!ps[i].isConst : undefined;
  }

  /** ポインタの値の式 x の指す先が const か（*x・x[i]・x->f を書き換えられないか。ADR-026） */
  pointeeConst(x) {
    const t = decay(x.ctype);
    return isPointer(t) && !isPointer(t.to) && !isFunc(t.to) && this.constBase(x);
  }

  /**
   * gcc・g++ の文面の、ポインタの先の書き方（ADR-026）：*p（g++ は * p）、p[0] は *p、p[2] は *(p + 8)（バイトの数）、
   * p[i] は *(p + (sizetype)((long unsigned int)i * 4))。ほかの添字の式は、gcc の書き方に合わせていない
   */
  derefText(p, idx) {
    const cpp = this.ast.lang === 'cpp';
    if (!idx && p.type === 'BinaryExpression' && p.operator === '+' && isPointer(decay(p.left.ctype))) return this.derefText(p.left, p.right);
    // const int *const p の *p：gcc・g++ は (const int *)p と書く
    const P = p.type === 'Identifier' && p.binding?.selfConst ? `(const ${cpp ? gppTypeName(decay(p.ctype)) : gccTypeName(decay(p.ctype))})${p.name}` : this.gccText(p);
    const isLit = (x) => x.type === 'Literal' && isInteger(x.ctype);
    if (!idx || (isLit(idx) && Number(idx.value) === 0)) return `${cpp && !P.startsWith('(') ? '* ' : '*'}${P}`;
    const n = Math.max(decay(p.ctype).to.size, 1);
    if (isLit(idx)) return `*(${P} + ${Number(idx.value) * n})`;
    if (idx.type === 'Identifier' && isInteger(idx.ctype)) {
      const i = idx.name, unsigned = idx.ctype === T.ulong;
      const inner = n === 1 ? i : unsigned ? `${i} * ${n}` : cpp ? `((long unsigned int)${i}) * ${n}` : `(long unsigned int)${i} * ${n}`;
      const off = n === 1 ? (cpp ? `((sizetype)${i})` : `(sizetype)${i}`) : cpp ? `((sizetype)(${inner}))` : `(sizetype)(${inner})`;
      return `*(${P} + ${off})`;
    }
    // p[i + 1]：*(p + ((sizetype)i + 1) * 4)（g++ は *(p + ((((sizetype)i) + 1) * 4))）
    if (idx.type === 'BinaryExpression' && idx.operator === '+' && idx.left.type === 'Identifier' && isInteger(idx.left.ctype) && isLit(idx.right) && n > 1) {
      const i = idx.left.name, k = Number(idx.right.value);
      return cpp ? `*(${P} + ((((sizetype)${i}) + ${k}) * ${n}))` : `*(${P} + ((sizetype)${i} + ${k}) * ${n})`;
    }
    return `*(${this.sourceOf(p)} + ${this.sourceOf(idx)})`;
  }

  /** gcc・g++ の文面での式の書き方（a[i + 1] は g++ では a[(i + 1)]、p.a は g++ では p.P::a） */
  gccText(e) {
    const cpp = this.ast.lang === 'cpp';
    const self = () => `((const ${this.fn.owner.tag}*)this)`;   // const のメンバー関数の中の this（g++ の書き方）
    if (e.type === 'Identifier' && e.thisField && cpp && this.fn?.constMethod) return `${self()}->${(e.thisField.owner ?? this.fn.owner).tag}::${e.name}`;
    if (e.type === 'Identifier') return e.name;
    if (e.type === 'ThisExpression' && this.fn?.constMethod) return self();
    // v[i]・v.at(i)・s.front()・m.at(k)（ADR-025）：g++ はメンバー関数の呼び出しとして書く（v.std::vector<int>::operator[](0)）
    const lib = e.type === 'MemberExpression' && (e.vecIndex || e.stringIndex) ? { obj: e.object, fn: 'operator[]', arg: e.property }
      : e.type === 'CallExpression' && (e.vectorMethod || e.stringMethod || e.mapMethod || e.adapterMethod) ? { obj: e.callee.object, fn: e.vectorMethod ?? e.stringMethod ?? e.mapMethod ?? e.adapterMethod, arg: e.arguments[0] } : null;
    if (lib) {
      const ot = lib.obj.ctype, full = gppFull(ot);
      const isRefExpr = (o) => (o.type === 'Identifier' && isRef(o.binding?.type)) || (o.type === 'MemberExpression' && (o.vecIndex || o.stringIndex || o.mapIndex))
        || (o.type === 'CallExpression' && !!(o.vectorMethod || o.stringMethod || o.mapMethod));
      const obj = isRefExpr(lib.obj) ? `(& ${this.gccText(lib.obj)})->` : `${this.gccText(lib.obj)}.`;
      let arg = '';
      if (lib.arg && isMap(ot)) {   // キー：文字列リテラルは std::string を作る式
        arg = isStringType(ot.key) && lib.arg.isString ? `std::__cxx11::basic_string<char>(((const char*)${lib.arg.raw}), std::allocator<char>())` : this.gccText(lib.arg);
      } else if (lib.arg) {   // 添字：整数のリテラルと size_t の式はそのまま、ほかは size_type へのキャスト
        const x = this.gccText(lib.arg);
        arg = (lib.arg.type === 'Literal' && isInteger(lib.arg.ctype)) || lib.arg.ctype === T.ulong ? x
          : `((${full}::size_type)${lib.arg.type === 'BinaryExpression' ? `(${x})` : x})`;
      }
      return `${obj}${full}::${lib.fn}(${arg})`;
    }
    // メンバー関数・メンバーの演算子の呼び出し（b.B::get()・it.Iter::operator*()。ADR-039）
    if (cpp && e.type === 'CallExpression' && e.method?.obj) {
      return `${this.gccText(e.method.obj)}${e.method.arrow ? '->' : '.'}${e.method.owner.tag}::${e.callee.property.name}(${e.arguments.map(a => this.gccText(a)).join(', ')})`;
    }
    if (cpp && e.opCall?.owner && e.opCall.obj) {
      const name = e.type === 'UnaryExpression' ? `operator${e.operator}` : e.type === 'UpdateExpression' ? `operator${e.operator}` : null;
      if (name && !e.opCall.args.length) return `${this.gccText(e.opCall.obj)}.${e.opCall.owner.tag}::${name}()`;
    }
    if (e.type === 'Literal' && e.raw != null) return e.raw;
    if (e.type === 'BinaryExpression') return `${this.gccText(e.left)} ${e.operator} ${this.gccText(e.right)}`;
    if (e.type === 'UnaryExpression' && e.operator === '*') return this.derefText(e.argument, null);   // ADR-026
    if (e.type === 'MemberExpression' && e.computed && isPointer(e.object.ctype) && !e.swapped) return this.derefText(e.object, e.property);
    if (e.type === 'MemberExpression' && e.computed) {
      const i = this.gccText(e.property);
      return `${this.gccText(e.object)}[${cpp && e.property.type === 'BinaryExpression' ? `(${i})` : i}]`;
    }
    if (e.type === 'MemberExpression' && e.field) {
      const owner = e.field.owner ?? (e.arrow ? decay(e.object.ctype).to : e.object.ctype);
      return `${this.gccText(e.object)}${e.arrow ? '->' : '.'}${cpp ? `${owner.tag}::` : ''}${e.field.name}`;
    }
    return this.ast.source.slice(e.range[0], e.range[1]);
  }

  /** const のオブジェクトの、g++ の文面の型（'const P'・'const std::string' {aka …}・vector の要素は __alloc_traits の名前。ADR-025） */
  constQuoted(e) {
    const t = e.ctype;
    const vecElem = (e.type === 'MemberExpression' && e.vecIndex) || (e.type === 'CallExpression' && ['at', 'front', 'back'].includes(e.vectorMethod));
    if (vecElem) {
      const f = gppFull(t);
      return `'const __gnu_cxx::__alloc_traits<${close(`std::allocator<${f}`)}, ${close(f)}::value_type' {aka 'const ${f}'}`;
    }
    // map のキー（pair の first）：g++ はテンプレートの引数の名前で書く（aka を付けない。ADR-030）
    const mapKey = e.type === 'MemberExpression' && e.field?.name === 'first' && isMapPair(e.field.owner ?? (e.arrow ? decay(e.object.ctype).to : e.object.ctype));
    if (isStringType(t)) return mapKey ? "'const std::__cxx11::basic_string<char>'" : "'const std::string' {aka 'const std::__cxx11::basic_string<char>'}";
    return `'const ${gppFull(t)}'`;
  }

  /** g++ の文面の、オペランドの型（文字列リテラルは 'const char [2]'、const の変数には const を付ける。ADR-025） */
  operandQuoted(e) {
    if (e.ctype === undefined) this.expr(e);
    if (e.isString) return `'const char [${e.ctype.length}]'`;
    if (e.lvalue && this.readOnly(e)) return this.constQuoted(e);
    return gppQuoted(e.ctype);
  }

  /**
   * const のオブジェクトで、オブジェクトを書き換えるメンバー関数を呼ぶ（ADR-025）：
   * g++ は「passing 'const P' as 'this' argument discards qualifiers」と書く。obj はオブジェクトの式（なければ this）
   */
  discardsError(obj, name, at, viaPointer = false) {
    const t = viaPointer ? decay(obj.ctype).to : obj?.ctype;
    const what = viaPointer ? `'const ${gppFull(t)}'` : obj ? this.constQuoted(obj) : `'const ${this.fn.owner.tag}'`;
    const kind = viaPointer ? 'const のオブジェクトを指すポインタ' : !obj ? 'const のメンバー関数の中のオブジェクト（自分）' : isStringType(t) ? 'const の文字列' : isAdapter(t) ? `const の ${t.adapter}` : isVector(t) ? 'const の vector' : isMap(t) ? 'const の map' : 'const のオブジェクト';
    const tail = !obj || (isStruct(t) && t.cls) ? `（const のオブジェクトで呼べるのは、const を付けたメンバー関数だけです）` : '';
    return this.error(`${obj ? `${this.sourceOf(obj)} は ` : ''}${kind}なので、中身を書き換える ${name} は使えません${tail}`, at,
      `passing ${what} as 'this' argument discards qualifiers [-fpermissive]`);
  }

  /** 式の型を求めて e.ctype に入れる */
  expr(e) {
    const t = this.exprType(e);
    e.ctype = t;
    return t;
  }

  exprType(e) {
    switch (e.type) {
      case 'RangeTemp': return e.ctype;   // 範囲 for の隠れた変数（ADR-039）
      case 'Literal':
        if (e.isString) e.lvalue = true;
        return e.ctype;
      case 'Identifier': {
        if (e.qualifier) {   // Counter::count（static のデータメンバー。ADR-023）
          const sr = this.staticOf(e.qualifier, e.name);
          if (sr) return this.useStatic(e, sr);
          if (this.methodOwner(e.qualifier, e.name)) throw this.error(`${e.qualifier.tag}::${e.name} はメンバー関数です。${e.qualifier.tag}::${e.name}() のように呼び出します`, e, 'invalid use of non-static member function');
          throw this.error(`${e.qualifier.tag} に ${e.name} はありません`, e, `'${e.name}' is not a member of '${e.qualifier.tag}'`);
        }
        const info = e.std ? null : this.lookup(e.name);
        if (info?.kind === 'static') return this.useStatic(e, info);
        if (this.ast.lang === 'cpp' && !info) {
          const st = this.stdName(e);
          if (st) return st;
        }
        if (!info) {
          if (BUILTIN_SIGS[e.name]) return this.builtinType(e);
          // FILE *fp = …;（型 FILE を知らないので、掛け算と読んだ所）：ファイルの読み書きはまだ（ADR-030）
          if (e.name === 'FILE') throw this.unsupportedError('ファイルの読み書き（FILE）', e, 'file input/output (FILE)');
          // 宣言の初期化子のほかの PTHREAD_MUTEX_INITIALIZER（glibc は { … } に展開するので、式には書けない。ADR-048 段階 3）
          if (this.ast.lang === 'c' && /^PTHREAD_(MUTEX|COND)_INITIALIZER$/.test(e.name) && this.ast.includes.includes('pthread.h')) {
            throw this.error(`${e.name} は、宣言の初期化（pthread_mutex_t m = ${e.name};）にだけ使えます。あとから初期化するときは pthread_${e.name.includes('MUTEX') ? 'mutex' : 'cond'}_init を使います`, e, "expected expression before '{' token");
          }
          // ws・skipws・hexfloat など、まだ扱わない操作子（ADR-052 ★1）
          if (this.ast.lang === 'cpp' && MANIPS_LATER.has(e.name) && this.ast.includes.includes('iostream')) {
            throw this.existsButLater(`操作子 ${e.name}`, e, `the manipulator '${e.name}'`);
          }
          if (UNSUPPORTED_LIBRARY.has(e.name) || (e.called && (STD_C.has(e.name) || (this.ast.lang === 'cpp' && STD_CPP.has(e.name))))) {
            const lib = this.libraryName(e);
            if (!lib?.header) throw lib?.error ?? this.existsButLater(e.name, e, `'${e.name}'`);
          }
          const lib = this.libraryName(e);
          if (lib?.error) throw lib.error;
          if (lib && e.called && this.ast.lang === 'c') throw this.error(`${e.name} を使うには #include <${lib.header}> が必要です`, e, `implicit declaration of function '${e.name}'`);
          throw this.error(`${e.name} が宣言されていません${lib ? `（${e.name} を使うには、<${lib.header}> を #include します）` : ''}`, e, `'${e.name}' undeclared${this.fn ? ' (first use in this function)' : ' here (not in a function)'}`);
        }
        if (info.kind === 'uncaptured') {
          throw this.error(`${e.name} はラムダ式の外の変数です。使うには [${e.name}] か [&${e.name}] でキャプチャします`, e, `'${e.name}' is not captured`);
        }
        if (info.kind === 'enum') { e.enumValue = info.value; return T.int; }
        if (info.kind === 'field') {
          // static のメンバー関数の中：オブジェクトがないので、フィールドは使えない（ADR-023）
          if (this.fn?.isStatic) throw this.error(`${e.name} はフィールドです。static のメンバー関数の中では、オブジェクトのフィールドは使えません（static のメンバーだけ使えます）`, e, `invalid use of member '${(info.field.owner ?? this.fn.owner).tag}::${e.name}' in static member function`);
          // 基底クラスの private のフィールドは、派生クラスのメンバー関数からも使えない（Phase 7）
          const fo = info.field.owner ?? this.fn.owner;
          const acc = fo.cls?.access.get(info.field.name);
          if (fo.cls && !this.accessible(fo, acc)) {
            throw this.error(`${fo.tag} の ${info.field.name} は ${acc} なので、派生クラスの中からも使えません（protected にすると使えます）`, e,
              `'${gppTypeName(info.field.type)} ${fo.tag}::${info.field.name}' is ${acc} within this context`);
          }
          e.thisField = info.field; e.lvalue = true; return isRef(info.type) ? info.type.to : info.type;
        }
        if (info.kind === 'template') throw this.unsupportedError(`関数テンプレート ${e.name} を、呼び出さずに値として使うこと`, e, `using the function template '${e.name}' as a value`);
        if (info.kind === 'method') throw this.error(`${e.name} はメンバー関数です。${e.name}() のように呼び出します`, e, 'invalid use of non-static member function');
        if (info.kind === 'func') {
          e.funcName = e.name;
          // 多重定義した関数の名前を値として使う（int (*f)(int) = twice;）：入れる先の型で選ぶ（convertible。Phase 6a）
          if (info.overloads?.length > 1) e.overloadSet = info.overloads;
          return info.type;
        }
        e.binding = info;   // どの宣言の名前か（notices.js が使う）
        e.lvalue = true;
        // va_list の変数は、va_start・va_arg・va_end・va_copy に渡すだけ（ADR-031。ほかの関数に渡す vprintf などはまだ）
        if (info.type === T.valist && !e.vaArg && !e.vaAssign) {
          throw this.unsupportedError('va_list の変数を、va_start・va_arg・va_end・va_copy に渡すほかに使うこと', e, 'using a va_list other than in va_start, va_arg, va_end and va_copy');
        }
        if (isRef(info.type)) { e.refVar = true; return info.type.to; }
        return info.type;
      }
      case 'MemberExpression': {
        e.object.postfixOperand = true;   // 値を見せるときにかっこを付ける（ADR-006。interpreter.js の CRecorder）
        if (e.computed) {
          let a = this.rvalue(e.object);
          if (isStruct(a) && a.cls && this.ast.lang === 'cpp') {   // v[i]（operator[]。Phase 8）
            this.rvalue(e.property);
            return this.operatorCall(e, '[]', [e.object, e.property]);
          }
          if (isMap(a)) {   // m[k]（キーがなければ足す。ADR-009 の追記 5c）
            if (this.readOnly(e.object)) throw this.discardsError(e.object, '[ ]', e);   // const の map は [ ] で読めない（足すかもしれない。ADR-025）
            if (e.property.initList) {   // m[{1, 2}]（ADR-044）：キーにできない { } は、g++ と同じく [ ] が合わないと知らせる
              try {
                this.braceExpr(e.property, a.key);
                this.initializer(e.property, a.key, e);
              } catch (err) {
                if (err.unsupported) throw err;
                throw this.error(`m[{ … }] の { } を、キーの型 ${typeName(a.key)} の値にできません`, e,
                  `no match for 'operator[]' (operand types are '${gppTypeName(a)}' and '<brace-enclosed initializer list>')`);
              }
            } else this.initializer(e.property, a.key, e);
            e.userCompare = this.mapKeyCompare(a, e);   // 構造体のキー（ADR-044）
            e.mapIndex = true;
            e.lvalue = true;
            return a.val;
          }
          if (e.property.initList) throw this.unsupportedError('map でない [ ] の中の { }', e.property, 'a braced list as a subscript');   // ADR-044
          let i = this.rvalue(e.property);
          if (isAdapter(a)) {   // q[0]・s[0]：queue・stack・priority_queue・set には [ ] がない（ADR-034）
            throw this.error(`${a.adapter} の要素は [ ] で読めません（${{ queue: 'q.front()・q.back()', stack: 's.top()', priority_queue: 'pq.top()', set: '範囲 for・s.count(x)' }[a.adapter]} を使います）`, e,
              `no match for 'operator[]' (operand types are '${gppTypeName(a)}' and '${gppTypeName(i)}')`);
          }
          if (isVector(a)) {   // v[i]（ADR-009 の追記 5c）
            if (!isInteger(i)) throw this.error('vector の添字は整数にします', e.property, "no match for 'operator[]'");
            e.vecIndex = true;
            e.lvalue = true;
            return a.of;
          }
          if (isStringType(a)) {   // s[i]（std::string の文字。ADR-009 の追記 5a）
            if (!isInteger(i)) throw this.error('文字列の添字は整数にします', e.property, "no match for 'operator[]'");
            e.stringIndex = true;
            e.lvalue = true;
            return T.char;
          }
          if (isRandomIter(a)) {   // it[n]（ADR-038。vector・string のイテレーター）
            if (!isInteger(i)) throw this.error('イテレーターの添字は整数にします', e.property, "no match for 'operator[]'");
            e.iterIndex = true;
            e.lvalue = true;
            return a.to;
          }
          if (isInteger(a) && isPointer(i)) { [a, i] = [i, a]; e.swapped = true; }
          if (!isPointer(a)) throw this.error('[ ] は配列かポインタに付けます', e, 'subscripted value is neither array nor pointer nor vector');
          if (!isInteger(i)) throw this.error('配列の添字は整数にします', e.property, 'array subscript is not an integer');
          e.lvalue = true;
          return a.to;
        }
        let st = this.expr(e.object);
        if (e.object.type === 'CallExpression' && e.object.adapterMethod === 'insert') {   // s.insert(x).second（ADR-034）
          throw this.unsupportedError('set の insert の戻り値（入ったかどうかは、入れる前に s.count(x) で調べます）', e, "the return value of std::set::insert");
        }
        if (isStringType(st) || isVector(st) || isMap(st)) {
          throw this.error(`${e.property.name} は文字列のメソッドです。s.${e.property.name}() のように呼び出します`, e, `invalid use of non-static member function`);
        }
        if (e.arrow && isIter(decay(st)) && isStruct(decay(st).to)) {   // it->first・it->x（ADR-038）
          e.iterArrow = true;
          st = decay(st).to;
        } else if (e.arrow) {
          st = decay(st);
          if (isOwningSmart(st)) { e.smartArrow = true; st = ptr(st.of); }   // p->x（ADR-046）：指す先のフィールド
          // it->x（operator->() を書いたクラス。ADR-039）：(it.operator->())->x と読む。返したものがまたクラスなら、その operator-> を続けて呼ぶ（C++ の決まり）
          for (let n = 0; isStruct(st) && st.cls && this.methodOwner(st, 'operator->') && n < 8; n++) {
            const inner = { type: 'UnaryExpression', operator: '->', argument: e.object, loc: e.object.loc, end: e.object.end, range: e.object.range, arrowCall: true };
            st = decay(this.operatorCall(inner, '->', [e.object]));
            e.object = inner;
          }
          if (!isPointer(st) || !isStruct(st.to)) throw this.error(`-> は構造体へのポインタに付けます（${typeName(st)} には付けられません）`, e, `invalid type argument of '->' (have '${typeName(st)}')`);
          st = st.to;
        } else if (!isStruct(st)) {
          if (isPointer(st) && isStruct(st.to)) {
            const objText = this.ast.source.slice(e.object.range[0], e.object.range[1]);
            throw this.error(`${objText} はポインタです。ポインタが指す構造体のフィールドは -> で書きます（${objText}->${e.property.name}）`, e,
              `'${objText}' is a pointer; did you mean to use '->'?`);
          }
          throw this.error('. は構造体に付けます', e, `request for member '${e.property.name}' in something not a structure or union`);
        }
        if (!st.fields) throw this.error(`${typeName(st)} の中身が定義されていません`, e, `invalid use of undefined type '${typeName(st)}'`);
        const sr = this.staticOf(st, e.property.name);
        if (sr) {   // a.count・p->count（static のデータメンバー。オブジェクトは使わない。ADR-023）
          if (!['Identifier', 'ThisExpression'].includes(e.object.type)) throw this.unsupportedError(`変数でない式から static のメンバーを使うこと（${sr.owner.tag}::${sr.sm.name} と書きます）`, e, 'accessing a static member through an expression');
          e.type = 'Identifier';
          delete e.object; delete e.property; delete e.arrow; delete e.computed;
          return this.useStatic(e, sr);
        }
        const mOwner = this.methodOwner(st, e.property.name);
        if (mOwner) {
          const ov = mOwner.cls.ovs.get(e.property.name)[0];
          throw this.error(`${e.property.name} はメンバー関数です。${e.property.name}() のように呼び出します`, e,
            `invalid use of non-static member function '${gppTypeName(ov.type.ret)} ${st.tag}::${e.property.name}(${ov.type.params.map(gppTypeName).join(', ')})'`);
        }
        const f = st.fields.find(x => x.name === e.property.name);
        if (!f && isPair(st) && e.property.name === 'swap') throw this.unsupportedError('pair のメソッド swap（swap(p, q) と書きます）', e.property, 'std::pair::swap');   // ADR-033
        if (!f) throw this.error(`${typeName(st)} にフィールド ${e.property.name} はありません${isPair(st) ? '（pair のフィールドは first と second です）' : ''}`, e.property, `'${isPair(st) ? `struct ${gppFull(st)}` : typeName(st)}' has no member named '${e.property.name}'`);
        const fOwner = f.owner ?? st;
        const fAccess = fOwner.cls?.access.get(f.name);
        if (fOwner.cls && !this.accessible(fOwner, fAccess)) {
          throw this.error(`${fOwner.tag} の ${f.name} は ${fAccess} なので、${fAccess === 'private' ? 'クラスの外' : 'クラスとその派生クラスの外'}からは使えません`, e,
            `'${gppTypeName(f.type)} ${fOwner.tag}::${f.name}' is ${fAccess} within this context`);
        }
        e.field = f;
        e.lvalue = e.arrow || e.object.lvalue;
        return f.type;
      }
      case 'CallExpression': return this.call(e);
      case 'LambdaExpression': return this.lambdaExpr(e);
      case 'ThisExpression':
        if (!this.fn?.owner) throw this.error('this はメンバー関数の中でだけ使えます', e, "invalid use of 'this' in non-member function");
        if (this.fn.isStatic) throw this.error('static のメンバー関数には this がありません（オブジェクトなしで呼ぶ関数です）', e, "'this' is unavailable for static member functions");
        return ptr(this.fn.owner);
      case 'PairConvert': return e.ctype;   // 型の違う pair の変換（convertible が包む。ADR-033）
      case 'ConstructExpression': {
        if (isSyncType(e.ctype) || isDuration(e.ctype)) return this.threadConstruct(e);   // thread(f, 1)・chrono::milliseconds(100)（ADR-048）
        if (isStruct(e.ctype) && e.ctype.abstract) throw this.error(`${e.ctype.tag} は純粋仮想関数（= 0）のある抽象クラスなので、オブジェクトを作れません`, e, `cannot allocate an object of abstract type '${e.ctype.tag}'`);
        if (isExc(e.ctype)) {   // runtime_error("メッセージ")・exception()
          const want = e.ctype.base ? 1 : 0;
          if (e.args.length !== want) throw this.error(`${e.ctype.name} の ( ) には${want ? 'メッセージ（文字列）を 1 つ' : '何も'}書きます`, e, `no matching function for call to 'std::${e.ctype.name}::${e.ctype.name}(${e.args.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
          if (want) { const t = this.rvalue(e.args[0]); if (!(isStringType(t) || strLike(t))) throw this.error(`${e.ctype.name} のメッセージは文字列にします`, e.args[0], `no matching function for call to 'std::${e.ctype.name}::${e.ctype.name}(${gppTypeName(t)})'`); }
          return e.ctype;
        }
        if (isStringType(e.ctype)) {   // string()・string("ab")・string(s)：文字列（か char *）から作る
          if (e.args.length === 2 && !e.brace && isArith(this.rvalue(e.args[0]))) {   // string(3, 'x')：同じ文字を n 個
            this.rvalue(e.args[1]); this.convertible(e.args[1], T.char, e.args[1], 'init');
            e.fill = true;
            return T.string;
          }
          if (e.args.length > 1) throw this.unsupportedError('string の作り方のうち、文字の数と文字（string(3, \'x\')）・文字列（string(s)）の 1 つ以外のもの', e, 'this std::string constructor');
          if (e.args.length) { this.rvalue(e.args[0]); this.convertible(e.args[0], T.string, e.args[0], 'init'); }
          return T.string;
        }
        if (isVector(e.ctype)) { e.vecInit = this.vectorInit(e.ctype, e.args, e.brace, null, e); return e.ctype; }
        if (isMap(e.ctype)) { e.mapInit = this.mapInit(e.ctype, e.args, e.brace, null, e); return e.ctype; }
        // Counter(5)・Counter{1, 2}（ADR-009 の追記 5b）
        const st = e.ctype;
        if (isPair(st)) {   // pair<int, int>(1, 2)・pair<int, int>{}・{1, 2}（ADR-033）
          if (e.args.length !== 0 && e.args.length !== 2) throw this.pairArgsError(st, e.args, !e.brace, e);
          e.args.forEach((a, i) => { this.braceExpr(a, st.fields[i].type); this.rvalue(a); this.convertible(a, st.fields[i].type, a, 'init'); this.markCopy(a, st.fields[i].type); });
          if (e.args.length) e.aggregate = true;
          return st;
        }
        if (!this.ctorsOf(st)) e.args.forEach((a, i) => { if (st.fields[i]) this.braceExpr(a, st.fields[i].type); });
        if (!this.ctorsOf(st) && e.args.length) { e.aggregate = true; e.args.forEach((a, i) => { this.rvalue(a); if (st.fields[i]) this.convertible(a, st.fields[i].type, a, 'init'); }); }
        else e.ctor = this.resolveCtor(st, e.args, e);
        if (this.needsDtor(st)) e.tempDtor = true;
        return st;
      }
      case 'NewExpression': {
        // new T・new T(値)・new T[n]（ADR-009 の追記 5a）
        const t = e.allocType;
        if (isVoid(t)) throw this.error('void の領域は new で作れません', e, "invalid use of 'void'");
        if (isStruct(t) && t.abstract) throw this.error(`${t.tag} は純粋仮想関数（= 0）のある抽象クラスなので、new で作れません（派生クラスを作ります）`, e, `invalid new-expression of abstract class type '${t.tag}'`);
        if (e.count) {
          const ct = this.rvalue(e.count);
          if (!isInteger(ct)) throw this.error('new T[n] の n には整数を書きます', e.count, `size in array new must have integral type`);
        }
        if (isStruct(t) && (t.cls || e.brace)) {   // new Counter("b")（ADR-009 の追記 5b）・new Point{1, 2}
          if (e.brace && !this.ctorsOf(t)) {   // コンストラクタのない構造体：フィールドを順に
            if ((e.init ?? []).length > t.fields.length) throw this.error(`${typeName(t)} の初期化子が多すぎます`, e, `too many initializers for '${gppTypeName(t)}'`);
            (e.init ?? []).forEach((a, i) => this.initializer(a, t.fields[i].type, e));
            e.aggregate = true;
            return this.newResult(e, t);
          }
          if (e.count) { if (this.ctorsOf(t)) e.ctor = this.resolveCtor(t, [], e); }
          else e.ctor = this.resolveCtor(t, e.init ?? [], e);
          return this.newResult(e, t);
        }
        if (e.init && (isStringType(t) || isVector(t) || isMap(t))) {   // new string("ab")・make_shared<string>("ab")・make_unique<vector<int>>(v)（ADR-046）
          if (e.init.length > 1 || (e.init.length === 1 && !isStringType(t) && !sameType(decay(this.rvalue(e.init[0])), t))) {
            throw this.unsupportedError(`${typeName(t)} を、値を並べて new・make_unique・make_shared で作ること（同じ型の値か、空で作れます）`, e, `new '${gppTypeName(t)}' with constructor arguments`);
          }
          if (e.init.length === 1) { this.rvalue(e.init[0]); this.convertible(e.init[0], t, e.init[0], 'init'); }
          return this.newResult(e, t);
        }
        if (e.init) {
          if (e.init.length > 1 || (e.init.length === 1 && !isArith(t) && !isPointer(t))) {
            throw this.error('new T(値) の値は 1 つだけ書けます（数・ポインタの型）', e, 'new initializer expression list treated as compound expression');
          }
          if (e.init.length === 1) { this.rvalue(e.init[0]); this.convertible(e.init[0], t, e.init[0], 'init'); }
        }
        return this.newResult(e, t);
      }
      case 'DeleteExpression': {
        const t = this.rvalue(e.argument);
        if (!isPointer(t)) throw this.error('delete には、new で確保した領域を指すポインタを渡します', e, `type '${gppTypeName(t)}' argument given to 'delete', expected pointer`);
        if (isStruct(t.to) && this.needsDtor(t.to)) e.dtorType = t.to;
        return T.void;
      }
      case 'UnaryExpression': {
        const op = e.operator;
        if (op === '&') {
          const t = this.expr(e.argument);
          if (!e.argument.lvalue && !isFunc(t)) throw this.error('& は変数・配列の要素などに付けます', e, 'lvalue required as unary \'&\' operand');
          return ptr(t);
        }
        let t = this.rvalue(e.argument);
        if ((op === '-' || op === '!' || op === '+' || op === '*') && this.ast.lang === 'cpp') {   // -v・!v（operator-()。Phase 7c）・*it（自分で書いたイテレーターの operator*()。ADR-039）
          const oc = this.operatorCall(e, op, [e.argument]);
          if (oc) return oc;
          t = decay(e.argument.ctype);   // 型変換の演算子で数にしたとき（ADR-015）
        }
        if (op === '*' && isIter(t)) {   // *it（ADR-038）：指す要素（set・const_iterator は const）
          e.lvalue = true;
          e.iterDeref = true;
          return t.to;
        }
        if ((op === '*' || op === '!') && isSmart(t)) {   // *p・!p（ADR-046）：指す先・空かどうか。weak_ptr には * も ! もない（lock() で shared_ptr にする）
          if (t.smart === 'weak') throw this.error(`weak_ptr の先は ${op} で使えません（${this.sourceOf(e.argument)}.lock() で shared_ptr にしてから使います）`, e, `no match for 'operator${op}' (operand type is '${gppTypeName(t)}')`);
          if (op === '!') return T.int;
          e.lvalue = true;
          e.smartDeref = true;
          return t.of;
        }
        if (op === '*') {
          if (!isPointer(t)) throw this.error(`* はポインタに付けます（${typeName(t)} には付けられません）`, e, `invalid type argument of unary '*' (have '${typeName(t)}')`);
          if (isVoid(t.to)) throw this.error('void * のポインタの先は読めません（型を付けたポインタにします）', e, "dereferencing 'void *' pointer");
          e.lvalue = !isFunc(t.to);   // 関数へのポインタの * は関数（(*f)(1, 2) と呼べる。値を入れる場所ではない）
          return t.to;
        }
        if (op === '!') {
          if (isStream(t)) return T.bool;   // !cin・!ss（失敗していれば真。ADR-052）
          if (!isScalar(t)) throw this.error('! は数かポインタに付けます', e, "wrong type argument to unary exclamation mark");
          return T.int;
        }
        if (!isArith(t) || (op === '~' && !isInteger(t))) throw this.error(`${op} は数に付けます`, e, `wrong type argument to ${op === '~' ? 'bit-complement' : 'unary ' + (op === '-' ? 'minus' : 'plus')}`);
        return promote(t);
      }
      case 'UpdateExpression': {
        if (!e.prefix) e.argument.postfixOperand = true;
        const t = this.lvalue(e.argument, e.operator);
        if (isStruct(t) && t.cls && this.ast.lang === 'cpp') {   // ++v・v++（operator++()・operator++(int)。Phase 8）
          const dummy = { type: 'Literal', value: 0, raw: '0', ctype: T.int, loc: e.loc, range: e.range };
          return this.operatorCall(e, e.operator, e.prefix ? [e.argument] : [e.argument, dummy]);
        }
        if (isIter(t) && t.forward && e.operator === '--') {   // unordered のイテレーターは前にしか進めない（ADR-040）
          throw this.error(`${typeName(t.cont)} のイテレーターは前にしか進めません（-- で戻ることはできません）`, e,
            e.prefix ? `no match for 'operator--' (operand type is '${gppIterImpl(t)}')` : "no 'operator--(int)' declared for postfix '--' [-fpermissive]");
        }
        if (isIter(t)) { e.iterUpdate = true; return t; }   // ++it・it--（ADR-038）
        if (isAtomic(t)) {   // ++c・c--（atomic。ADR-048）：ひとまとまりの操作。bool の atomic にはない
          if (t.of === T.bool) throw this.error(`atomic<bool> には ${e.operator} を使えません`, e, `no match for 'operator${e.operator}' (operand type is '${gppTypeName(t)}')`);
          e.atomicOp = true;
          return t.of;
        }
        if (!isArith(t) && !isPointer(t)) throw this.error(`${e.operator} は数かポインタの変数に付けます`, e, `wrong type argument to ${e.operator === '++' ? 'increment' : 'decrement'}`);
        return t;
      }
      case 'AssignmentExpression': {
        if (e.left.type === 'Identifier') e.left.vaAssign = true;   // ap = bp：va_list への代入は、下の lvalue が配列と同じに止める（ADR-031）
        const lt = this.lvalue(e.left, e.operator, e.right);
        if (e.operator === '=') this.braceExpr(e.right, lt, 'assign');   // p = {1, 2};（ADR-033）
        let rt = this.rvalue(e.right);
        if (isAtomic(lt)) return this.atomicAssign(e, lt, rt);   // c = 5・c += 2（ADR-048）
        if (isSyncType(lt) && e.operator === '=') {   // t = thread(f)（ADR-048）。mutex・lock_guard は代入できない
          const n = gppTypeName(lt);
          if (!isThreadType(lt) && lt.kind !== 'future') {
            if ((lt.kind === 'lock' && !lt.guard) || lt.kind === 'promise') throw this.unsupportedError(`${lt.kind === 'lock' ? 'unique_lock' : 'promise'} への代入`, e, `assigning to a std::${lt.kind === 'lock' ? 'unique_lock' : 'promise'}`);
            throw this.error(`${typeName(lt)} には代入できません`, e, `use of deleted function '${n}& ${n}::operator=(const ${n}&)'`);
          }
          this.convertible(e.right, lt, e, 'assign');
          e.threadAssign = true;
          return lt;
        }
        // s = {1, 2}・m = {{"a", 1}}：unordered は本物の operator=(initializer_list) の手順で入れ直す（バケツの数が写しと違う。ADR-040）
        if (e.operator === '=' && e.right.braceExpr && lt?.unordered && (e.right.mapInit ?? e.right.vecInit)?.kind === 'list') e.hashListAssign = true;
        if (this.ast.lang === 'cpp' && (e.operator !== '=' || (isStruct(lt) && lt.cls && this.methodOwner(lt, 'operator=')))) {   // a += b（operator+=。Phase 7c）・a = b（operator=。Phase 8）
          const oc = this.operatorCall(e, e.operator, [e.left, e.right]);
          if (oc) return oc;
          rt = decay(e.right.ctype);   // 型変換の演算子で数にしたとき（x += m。ADR-015）
        }
        if (e.operator === '=') {
          this.convertible(e.right, lt, e, 'assign', undefined, this.knownConst(e.left));
          if (isSmart(lt)) e.smartAssign = true;   // 前に指していた先を手放す（ADR-046）
          else if (ownsDtor(lt) || (isStruct(lt) && classDtor(lt))) {   // v = w・v = move(w)・v = f()：前の要素のうち、本物が壊すものを壊す（ADR-047）
            e.dtorAssign = e.right.moveConsume || ['CallExpression', 'ConstructExpression'].includes(e.right.type) ? 'move' : 'copy';
            if (e.right.type === 'CallExpression' && !isStruct(lt)) e.right.prvalueConsumed = true;   // クラスの一時的な値は、移したあと文の終わりに壊す
          }
        } else {
          const op = e.operator.slice(0, -1);
          // k += c + 'A' - 'a'（string に数を足す。XR-083）：operator+=(char) が選ばれ、数は char に変換される（k + 数 は誤りのまま）
          if (op === '+' && isStringType(lt) && isArith(rt) && !isCharType(rt)) {
            e.right = { type: 'CastExpression', targetType: T.char, argument: e.right, ctype: T.char, implicit: true, loc: e.right.loc, end: e.right.end, range: e.right.range };
            rt = T.char;
          }
          e.opType = this.binaryType(op, lt, rt, e);
        }
        return lt;
      }
      case 'BinaryExpression': {
        if ((e.operator === '==' || e.operator === '!=') && this.ast.lang === 'cpp') {   // p == nullptr・p != q（ADR-046）
          const sa = this.rvalue(e.left), sb = this.rvalue(e.right);
          if (isSmart(sa) || isSmart(sb)) return this.smartCompare(e, sa, sb);
        }
        const a = this.rvalue(e.left);
        if (isStream(a) && (e.operator === '<<' || e.operator === '>>')) return this.streamOp(e, a);
        const b = this.rvalue(e.right);
        if (this.ast.lang === 'cpp' && isPair(a) && isPair(b) && ['==', '!=', '<', '>', '<=', '>='].includes(e.operator)) return this.pairCompare(e, a, b);   // ADR-033
        const oc = this.ast.lang === 'cpp' ? this.operatorCall(e, e.operator, [e.left, e.right]) : null;
        if (oc) return oc;
        return this.binaryType(e.operator, decay(e.left.ctype), decay(e.right.ctype), e);   // 型変換の演算子で数にしたとき（ADR-015）
      }
      case 'LogicalExpression': {
        let a = this.rvalue(e.left), b = this.rvalue(e.right);
        if (this.convertClass(e.left, T.bool, 'context', e.left)) a = e.left.ctype;   // m && n（ADR-015）
        if (this.convertClass(e.right, T.bool, 'context', e.right)) b = e.right.ctype;
        if (!isScalar(a) || !isScalar(b)) throw this.error(`${e.operator} の両側は数かポインタにします`, e, `invalid operands to binary ${e.operator}`);
        return T.int;
      }
      case 'ConditionalExpression': {
        this.cond(e.test);
        const a = this.rvalue(e.consequent), b = this.rvalue(e.alternate);
        // C++ は、両側が同じ型ならその型のまま（b ? 'a' : 'b' は char。cout が文字で出す）。C は char でも int に上げる（XR-083）
        if (this.ast.lang === 'cpp' && a === b && isArith(a)) return a;
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        if (isPointer(a) && (isPointer(b) || isNullConstant(e.alternate))) return a;
        if (isPointer(b) && isNullConstant(e.consequent)) return b;
        if (a === b) return a;
        throw this.error('? : の 2 つの値の型が合いません', e, 'type mismatch in conditional expression');
      }
      case 'CastExpression': {
        let from = this.rvalue(e.argument);
        const to = e.targetType;
        if (isArith(to) && this.convertClass(e.argument, to, 'explicit', e)) from = e.argument.ctype;   // (int)m・int(m)・static_cast<int>(m)（ADR-015）
        if (isVoid(to)) return to;
        if (!isScalar(to)) throw this.error(`${typeName(to)} へのキャストはできません`, e, 'conversion to non-scalar type requested');
        if (!isScalar(from)) throw this.error(`${typeName(from)} の値はキャストできません`, e, `aggregate value used where ${isFloating(to) ? 'a floating-point' : 'an integer'} was expected`);
        if (isFloating(to) && isPointer(from) || isPointer(to) && isFloating(from)) throw this.error('ポインタと小数は変換できません', e, `pointer value used where a floating-point was expected`);
        const c = e.argument.type === 'CallExpression' ? e.argument : null;
        if (c && isPointer(to) && c.callee.type === 'Identifier' && ALLOCATORS.has(c.callee.name)) c.allocType = to.to;
        return to;
      }
      case 'SizeofExpression': {
        const t = e.argType ?? this.expr(e.argument);
        if (isFunc(t) || isVoid(t)) throw this.error('関数・void には sizeof を使えません', e, "invalid application of 'sizeof' to a void type");
        if (isStruct(t) && !t.fields) throw this.error(`${typeName(t)} の中身が定義されていません`, e, `invalid application of 'sizeof' to incomplete type '${typeName(t)}'`);
        e.sizeValue = t.size;
        return T.ulong;
      }
      case 'SequenceExpression': {
        let t = T.void;
        for (const x of e.expressions) t = this.rvalue(x);
        return t;
      }
      case 'ArrayExpression':
        if (this.ast.lang === 'cpp') throw this.error('{ … } はここには書けません（宣言の初期化・return・= の右・関数の引数・push_back で使えます）', e, 'expected primary-expression before \'{\' token');
        throw this.error('{ … } は宣言の初期化だけで使えます', e, 'expected expression before \'{\' token');
    }
    throw this.error(`まだ対応していない式です（${e.type}）`, e, `unsupported expression ${e.type}`);
  }

  binaryType(op, a, b, e) {
    if (isStringType(a) || isStringType(b)) return this.stringBinary(op, a, b, e);
    if (isIter(a) || isIter(b)) return this.iterBinary(op, a, b, e);
    // 同じ型の vector・deque の比べる演算（v == w・v < w）は g++ は通すが、エンジンはまだ（前は誤った誤りだった。ADR-043 で見つけた）
    if (['==', '!=', '<', '>', '<=', '>='].includes(op) && isPlainVector(a) && sameType(a, b)) {
      throw this.unsupportedError(`${typeName(a)} どうしを ${op} で比べること（要素を 1 つずつ比べます）`, e, `comparing '${gppTypeName(a)}' values with '${op}'`);
    }
    const bad = () => this.error(`${typeName(a)} と ${typeName(b)} には ${op} を使えません`, e,
      `invalid operands to binary ${op} (have '${typeName(a)}' and '${typeName(b)}')`);
    switch (op) {
      case '+':
        if (isPointer(a) && isInteger(b)) return a;
        if (isInteger(a) && isPointer(b)) return b;
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        throw bad();
      case '-':
        if (isPointer(a) && isInteger(b)) return a;
        if (isPointer(a) && isPointer(b)) return T.long;
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        throw bad();
      case '*': case '/':
        if (isArith(a) && isArith(b)) return usualArith(a, b);
        throw bad();
      case '%': case '&': case '|': case '^':
        if (isInteger(a) && isInteger(b)) return usualArith(a, b);
        throw bad();
      case '<<': case '>>':
        if (isInteger(a) && isInteger(b)) return promote(a);
        throw bad();
      case '<': case '>': case '<=': case '>=': case '==': case '!=':
        if ((op === '==' || op === '!=') && (e.left?.isString || e.right?.isString)) {
          throw this.error('文字列を == で比べると、中身ではなく置き場所（アドレス）を比べます。中身を比べるには strcmp を使います（strcmp(s, "abc") == 0）', e,
            'comparison with string literal results in unspecified behavior');
        }
        if (isArith(a) && isArith(b)) { e.cmpType = usualArith(a, b); return T.int; }
        if (isPointer(a) && isPointer(b)) return T.int;
        if ((op === '==' || op === '!=') && (isPointer(a) && isInteger(b) && isNullConstant(e.right) || isPointer(b) && isInteger(a) && isNullConstant(e.left))) return T.int;
        throw bad();
    }
    throw bad();
  }

  /**
   * イテレーターの 2 項演算（ADR-038）：vector・string のイテレーターは整数を足す・引く、イテレーターどうしの引き算（ptrdiff_t）・
   * 比べる演算（ポインタと同じ。e.iterPtr）。map・set のイテレーターは == と != だけ（e.iterNode）。const_iterator と iterator は比べられる
   */
  iterBinary(op, a, b, e) {
    const same = isIter(a) && isIter(b) && sameType(a.cont, b.cont);
    const bad = () => this.error(`${typeName(a)} と ${typeName(b)} には ${op} を使えません`, e,
      `no match for 'operator${op}' (operand types are ${gppQuoted(a)} and ${gppQuoted(b)})`);
    if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
      if (!same || (!a.random && op !== '==' && op !== '!=')) throw bad();
      if (a.random) e.iterPtr = true; else e.iterNode = true;
      return T.int;
    }
    if (!(isRandomIter(a) || isRandomIter(b))) throw bad();
    if (op === '+' && isRandomIter(a) && isInteger(b)) { e.iterPtr = true; return a; }
    if (op === '+' && isInteger(a) && isRandomIter(b)) { e.iterPtr = true; return b; }
    if (op === '-' && isRandomIter(a) && isInteger(b)) { e.iterPtr = true; return a; }
    if (op === '-' && same) { e.iterPtr = true; return T.long; }
    throw bad();
  }

  /**
   * 参照 r（型 rt）を式 e に結び付けられるか（ADR-009 の追記 5a）。'lvalue'（変数そのものに結び付ける）か
   * 'temp'（const の参照：式の結果を入れた一時的な場所に結び付ける）を返す。e の型はもう求めてある
   */
  bindRef(e, rt, at) {
    if (e.ctype === undefined) this.expr(e);
    this.sequence(e);
    const to = rt.to, from = e.ctype;
    if (streamFits(from, to)) return 'stream';   // ストリームの参照：ストリームそのものを渡す（Phase 7c）。ostream & に stringstream も（ADR-052）
    if (isStream(to) && isStream(from)) {
      throw this.error(`${typeName(to)} の参照には、${typeName(from)} は結び付けられません`, at,
        `invalid initialization of reference of type ${gppStreamQuoted(to, '&')} from expression of type ${gppStreamQuoted(from)}`);
    }
    // const の変数・オブジェクトを、const でない参照に結び付けることはできない（ADR-025）
    if (!rt.isConst && e.lvalue && !isArray(from) && this.ast.lang === 'cpp' && (sameType(from, to) || (isStruct(to) && isBaseOf(to, from))) && this.readOnly(e)) {
      throw this.error(`${this.sourceOf(e)} は const なので、書き換えられる参照（${typeName(rt)}）には結び付けられません（const ${typeName(to)} & にします）`, at,
        `binding reference of type ${refQuoted(to)} to ${this.constQuoted(e)} discards qualifiers`);
    }
    if (e.lvalue && !isArray(from) && (sameType(from, to) || (isStruct(to) && isBaseOf(to, from)))) return 'lvalue';   // 派生クラスの変数も基底クラスの参照に（Phase 7）
    const g = (t) => gppTypeName(t);
    if (!rt.isConst) {
      throw this.error(e.lvalue
        ? `${typeName(rt)} の参照は、${typeName(to)} の変数にしか結び付けられません（${typeName(from)} の値です）`
        : `${typeName(rt)} の参照は、変数に結び付けます（式の結果には結び付けられません。const ${typeName(to)} & なら結び付けられます）`, at,
        `cannot bind non-const lvalue reference of type '${g(to)}&' to ${e.lvalue ? 'a value' : 'an rvalue'} of type '${g(decay(from))}'`);
    }
    this.convertible(e, to, at, 'init');
    return 'temp';
  }

  /** sort(v.begin(), v.end())・sort(a, a + n)・reverse(…)（ADR-009 の追記 5c） */
  rangeFunc(e, name) {
    // sort は 3 つ目に比べ方の関数を渡せる（Phase 6b。ADR-010 の追記）
    if (e.arguments.length !== 2 && !(name === 'sort' && e.arguments.length === 3)) {
      throw this.error(`${name} には範囲（v.begin(), v.end()）${name === 'sort' ? 'と、比べ方の関数' : ''}を渡します`, e,
        `no matching function for call to '${name}(${e.arguments.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')})'`);
    }
    const [x, y] = e.arguments;
    const tx = this.rvalue(x), ty = this.rvalue(y);
    let elem, constIter = false;
    if (isRandomIter(tx) && isRandomIter(ty) && sameType(tx.cont, ty.cont)) {   // vector・string のイテレーターの範囲（ADR-038。値はポインタと同じ）
      elem = tx.to;
      e.rangeKind = 'pointer';
      constIter = tx.isConst || ty.isConst;
      if (tx.cont === T.string && e.arguments.length === 3) throw this.unsupportedError(`文字列の ${name} に比べ方の関数を渡すこと`, e, `std::${name} of a std::string with a comparison`);
    } else if (isPointer(tx) && isPointer(ty) && sameType(tx, ty)) {
      elem = tx.to;
      e.rangeKind = 'pointer';
    } else {
      throw this.error(`${name} の範囲が正しくありません`, e, `no matching function for call to '${name}(${gppTypeName(tx)}, ${gppTypeName(ty)})'`);
    }
    // const の vector・配列は並べ替えられない（ADR-025）。g++ はライブラリの中の書き換えで止める（文面はライブラリの中の式）
    // vector の const_iterator（const の vector の begin()・cbegin()。ADR-038）も同じ
    if (constIter || (!isIter(tx) && this.readOnly(x))) {
      const g = gppTypeName(elem);
      const owner = x.type === 'CallExpression' && (x.vectorMethod || x.stringMethod) ? x.callee.object : x;
      throw this.error(`${this.sourceOf(owner)} は const なので、${name} で要素を並べ替えることはできません`, e,
        name === 'reverse' ? `no matching function for call to 'swap(const ${g}&, const ${g}&)'`
          : `assignment of read-only location '${constIter ? `__first.${gppTypeName(tx)}::operator*()` : '* __first'}'`);
    }
    if (e.arguments.length === 3) this.comparator(e, e.arguments[2], elem);
    else if (name === 'sort' && isStruct(elem) && elem.cls && this.lessOperator(e, elem)) { /* operator< で比べる（Phase 7c） */ }
    else if (name === 'sort' && isPair(elem) && !pairComparable(elem)) throw this.unsupportedError('first・second が数・文字列・pair でない pair の sort', e, `std::sort of '${gppFull(elem)}'`);   // ADR-033
    else if (name === 'sort' && !(isArith(elem) || isStringType(elem) || pairComparable(elem))) {   // pair は first・second の順に比べる（ADR-033）
      throw this.error(`sort で並べられるのは数と文字列です（${typeName(elem)} には比べ方がありません。sort(…, 比べ方の関数) と書きます）`, e, `no match for 'operator<' (operand types are '${gppTypeName(elem)}' and '${gppTypeName(elem)}')`);
    }
    e.callee.cppFunc = name;
    e.callee.ctype = func(T.void, []);
    e.elemType = elem;
    return T.void;
  }

  /**
   * sort の比べ方の関数（Phase 6b。ADR-010 の追記）：関数の名前・関数へのポインタ・ラムダ式。引数は 2 つで、どちらも要素の型
   * （値渡し）か要素への参照、戻り値は真偽として使えるもの。多重定義した関数の名前は、引数の合うものを選ぶ。
   * 要素は、数・文字・文字列・ポインタ・構造体（コピーのコンストラクタ・デストラクタを書いていないもの。並べ替えの途中で
   * ライブラリがコピーを作るので、その呼び出しを本物どおりに見せられない）
   */
  comparator(e, c, elem) {
    const fits = (ft) => ft.params.length === 2 && ft.params.every(p => (isRef(p) ? sameType(p.to, elem) : sameType(p, elem) || (isArith(p) && isArith(elem))))
      && (isArith(ft.ret) || ft.ret === T.bool);
    const tn = (t) => typeName(t).replace(/\b_Bool\b/g, 'bool');   // C++ の書き方（bool）
    const bad = (ft) => this.error(`sort の比べ方の関数は、要素（${tn(elem)}）を 2 つ受け取って bool を返す関数にします`
      + `（${ft ? `${tn(ft)} は合いません` : '関数ではありません'}。例：bool 名前(${tn(elem)} a, ${tn(elem)} b)）`, c,
      fnEn(ft) ?? `no match for call to '(${ft ? gppTypeName(ptr(ft)) : gppTypeName(decay(c.ctype))}) (${gppTypeName(elem)}&, ${gppTypeName(elem)}&)'`);
    // 関数・関数へのポインタ（関数オブジェクト・ラムダ式でない）は、g++ はライブラリの中の呼び出しの誤りとして知らせる（ADR-045 の追記）
    const fnEn = (ft) => !ft || !plainFn ? null
      : ft.params.length !== 2 ? `too ${ft.params.length > 2 ? 'few' : 'many'} arguments to function`
        : ft.ret === T.void ? 'void value not ignored as it ought to be'
          : isArith(elem) && ft.params.some(q => isPointer(q)) ? `invalid conversion from '${gppTypeName(elem)}' to '${gppTypeName(ft.params.find(q => isPointer(q)))}' [-fpermissive]` : null;
    let plainFn = false;
    this.sortableClass(e, elem);
    let ft;
    if (c.type === 'Identifier' && this.lookup(c.name)?.kind === 'func') {
      const info = this.lookup(c.name);
      const ovs = info.overloads?.length ? info.overloads : [{ type: info.type, key: c.name }];
      const ov = ovs.filter(o => fits(o.type));
      plainFn = ovs.length === 1;
      if (ov.length !== 1) throw bad(ovs[0].type);
      this.expr(c);
      c.fnKey = ov[0].key ?? c.name;
      c.overloadSet = null;
      ft = ov[0].type;
      e.compare = { kind: 'function', key: c.fnKey };
    } else {
      const t = this.rvalue(c);
      if (isPointer(t) && isFunc(t.to)) { ft = t.to; e.compare = { kind: 'pointer' }; plainFn = true; }
      else if (t?.kind === 'closure') { ft = t.fn; e.compare = { kind: 'closure' }; }
      else if (isStruct(t) && t.cls && this.methodOwner(t, 'operator()')) return this.functorComparator(e, c, t, fits, bad);
      else throw bad(null);
      if (!fits(ft)) throw bad(ft);
    }
    e.compare.params = ft.params;
  }

  /**
   * sort の比べ方の関数オブジェクト（Cmp()・cmp。ADR-014）：operator() のうち、要素を 2 つ受け取るものを使う。
   * libstdc++ の std::sort は関数オブジェクトをコピーしながら渡していく（呼び出しごとに別のコピーのことがある）ので、
   * フィールドを書き換えうる関数オブジェクト（const でない operator() とフィールドを持つ）は、本物どおりに見せられない
   */
  functorComparator(e, c, t, fits, bad) {
    const mo = this.methodOwner(t, 'operator()');
    const ovs = mo.cls.ovs.get('operator()').filter(ov => fits(ov.type));
    if (ovs.length !== 1) throw bad(mo.cls.ovs.get('operator()')[0].type);
    const ov = ovs[0];
    if (!this.accessible(mo, ov.access)) {
      throw this.error(`${mo.tag}::operator() は ${ov.access} なので、sort から呼べません`, c,
        `'${gppTypeName(ov.type.ret)} ${mo.tag}::operator()(${ov.type.params.map(gppTypeName).join(', ')})${ov.node?.constMethod ? ' const' : ''}' is ${ov.access} within this context`);
    }
    if (!ov.node?.constMethod && t.fields.length) {
      const err = this.error(`フィールドのある関数オブジェクト（${typeName(t)}）を sort に渡すときは、operator() に const を付けます（sort は関数オブジェクトのコピーを使うので、フィールドを書き換えても元の ${typeName(t)} には残りません）`, c,
        `std::sort with a function object whose non-const operator() may change its fields is not supported yet`);
      err.unsupported = true;
      throw err;
    }
    if (this.needsDtor(t)) {
      const err = this.error(`デストラクタのある関数オブジェクト（${typeName(t)}）を sort に渡すことは、まだ対応していません（ライブラリがコピーを作って壊す呼び出しを、本物どおりに見せられません）`, c,
        `std::sort with a function object that has a destructor is not supported yet`);
      err.unsupported = true;
      throw err;
    }
    e.compare = { kind: 'functor', key: ov.key ?? 'operator()', owner: mo, params: ov.type.params };
  }

  /** new T(…)・make_unique<T>(…)・make_shared<T>(…) の結果の型（ADR-046） */
  newResult(e, t) {
    if (!e.smart) return ptr(t);
    e.smartTemp = true;
    return smartType(e.smart, t);
  }

  /**
   * スマートポインタの型との変換（ADR-046）。to か from がスマートポインタ。unique_ptr は写せず、移すだけ（右辺値から）。
   * shared_ptr は写せる（持ち主の数が 1 つ増える）。ポインタからは直接の初期化（p(new T)・reset・emplace_back）だけで作れる
   */
  smartConvertible(e, from, to, at, what) {
    const src = e.range ? this.sourceOf(e) : e.name ?? '…';
    const where = { init: ' in initialization', assign: ' in assignment', return: ' in return', arg: ' in argument passing' }[what] ?? '';
    const say = (ja, en) => { throw this.error(ja, at, en); };
    const into = `${typeName(to)} に${what === 'return' ? 'して返すこと' : what === 'arg' ? '渡すこと' : '入れること'}はできません`;
    if (!isSmart(to)) {
      if (what === 'return' || what === 'arg') say(`${typeName(from)} の値を${into}（指す先のポインタは ${src}.get() で取り出します）`, `could not convert '${src}' from '${gppTypeName(from)}' to '${gppTypeName(to)}'`);
      say(`${typeName(from)} の値を${into}${isPointer(to) ? `（指す先のポインタは ${src}.get() で取り出します）` : to === T.bool ? `（空かどうかは ${src} != nullptr と書きます）` : ''}`,
        `cannot convert '${gppTypeName(from)}' to '${gppTypeName(to)}'${where}`);
    }
    const isNull = e.isNullptr || (e.type === 'Literal' && e.value === 0 && isInteger(from) && !e.isChar);
    if (isNull && to.smart !== 'weak') return;
    if (isPointer(from) && to.smart !== 'weak') {
      const fits = sameType(from.to, to.of) || (isStruct(from.to) && isStruct(to.of) && isBaseOf(to.of, from.to));
      if (e.smartDirect && fits) { e.smartAdopt = to.smart; return; }
      if (e.smartDirect) say(`${typeName(from)} の値から ${typeName(to)} は作れません`, `no matching function for call to '${gppFull(to)}::${to.smart}_ptr(${gppTypeName(from)}&)'`);
      if (what === 'assign') say(`ポインタを ${typeName(to)} に = で入れることはできません（${this.sourceOf(at.left ?? e)}.reset(${src}) と書きます）`, `no match for 'operator=' (operand types are '${gppTypeName(to)}' and '${gppTypeName(from)}')`);
      if (what === 'return' || what === 'arg') say(`ポインタを ${typeName(to)} に${what === 'return' ? 'して返すこと' : '渡すこと'}はできません（make_${to.smart}<${typeName(to.of)}>(…) で作ります）`, `could not convert '${src}' from '${gppTypeName(from)}' to '${gppTypeName(to)}'`);
      say(`ポインタを = で ${typeName(to)} に入れることはできません（make_${to.smart}<${typeName(to.of)}>(…) で作るか、${typeName(to)} p(${src}); と書きます）`, `conversion from '${gppTypeName(from)}' to non-scalar type '${gppTypeName(to)}' requested`);
    }
    if (!isSmart(from)) say(`${typeName(from)} の値を${into}`, `conversion from '${gppTypeName(from)}' to non-scalar type '${gppTypeName(to)}' requested`);
    const fits = sameType(from.of, to.of) || (isStruct(from.of) && isStruct(to.of) && isBaseOf(to.of, from.of));
    const kindOk = to.smart === 'weak' ? from.smart !== 'unique' : to.smart === 'shared' ? true : from.smart === 'unique';
    if (!fits || !kindOk) {
      // make_unique<T>(…) の結果の型は、g++ の文面では型引数を省かずに書く（_MakeUniq<T>::__single_object）
      if (e.type === 'NewExpression' && e.smart === 'unique' && to.smart === 'unique' && what === 'init') say(`${typeName(from)} の値を${into}`, `conversion from 'unique_ptr<${gppTypeName(from.of)},default_delete<${gppTypeName(from.of)}>>' to non-scalar type 'unique_ptr<${gppTypeName(to.of)},default_delete<${gppTypeName(to.of)}>>' requested`);
      if (what === 'assign') say(`${typeName(from)} の値を${into}`, `no match for 'operator=' (operand types are '${gppTypeName(to)}' and '${gppTypeName(from)}')`);
      if (what === 'return' || what === 'arg') say(`${typeName(from)} の値を${into}`, `could not convert '${src}' from '${gppTypeName(from)}' to '${gppTypeName(to)}'`);
      say(`${typeName(from)} の値を${into}`, `conversion from '${gppTypeName(from)}' to non-scalar type '${gppTypeName(to)}' requested`);
    }
    // return p;（ローカルの変数・値で受け取った引数）：暗黙に移す（returnMoves が印を付ける）
    const info = what === 'return' && e.type === 'Identifier' ? this.lookup(e.name) : null;
    const implicitMove = info && (info.local || info.param) && !info.isStatic && !isRef(info.type);
    const lvalue = e.lvalue && !implicitMove;
    if (from.smart === 'unique' && to.smart === 'shared' && lvalue) {   // shared_ptr<T> s = u;：unique_ptr からは移すだけ
      const fix = `（unique_ptr から shared_ptr を作るときは move(${src}) と書きます）`;
      if (what === 'assign') say(`unique_ptr の ${src} を shared_ptr に = で写すことはできません${fix}`, `no match for 'operator=' (operand types are '${gppTypeName(to)}' and '${gppTypeName(from)}')`);
      if (what === 'return' || what === 'arg') say(`unique_ptr の ${src} を shared_ptr に写すことはできません${fix}`, `could not convert '${src}' from '${gppTypeName(from)}' to '${gppTypeName(to)}'`);
      say(`unique_ptr の ${src} を shared_ptr に写すことはできません${fix}`, `conversion from '${gppTypeName(from)}' to non-scalar type '${gppTypeName(to)}' requested`);
    }
    if (from.smart === 'unique' && lvalue) {
      const o = gppTypeName(from.of);
      const ctorText = `use of deleted function 'std::unique_ptr<_Tp, _Dp>::unique_ptr(const std::unique_ptr<_Tp, _Dp>&) [with _Tp = ${o}; _Dp = std::default_delete<${o}>]'`;
      const fix = `（unique_ptr は写せません。持ち主を移すときは move(${src}) と書きます）`;
      if (what === 'assign') say(`unique_ptr の ${src} を = で写すことはできません${fix}`, `use of deleted function 'std::unique_ptr<_Tp, _Dp>& std::unique_ptr<_Tp, _Dp>::operator=(const std::unique_ptr<_Tp, _Dp>&) [with _Tp = ${o}; _Dp = std::default_delete<${o}>]'`);
      say(`unique_ptr の ${src} を${what === 'arg' ? '値で渡して' : what === 'return' ? '返して' : ''}写すことはできません${fix}`, ctorText);
    }
    if (from.smart === 'shared' && to.smart === 'shared' && lvalue) e.smartCopy = true;   // 持ち主が 1 つ増える
    if (from.smart === 'unique' && to.smart === 'shared') e.smartToShared = true;
    e.smartTemp = false;   // 受け取った側が持つ
  }

  /** p == nullptr・p != q（ADR-046）：同じ種類のスマートポインタどうしか、nullptr と比べる */
  smartCompare(e, a, b) {
    const isNull = (x, t) => x.isNullptr || (x.type === 'Literal' && x.value === 0 && isInteger(t) && !x.isChar);
    const ok = (isOwningSmart(a) && (isNull(e.right, b) || (isSmart(b) && b.smart === a.smart && sameType(a.of, b.of))))
      || (isOwningSmart(b) && isNull(e.left, a));
    if (!ok) throw this.error(`${typeName(a)} と ${typeName(b)} は == で比べられません`, e, `no match for 'operator${e.operator}' (operand types are '${gppTypeName(a)}' and '${gppTypeName(b)}')`);
    e.smartCompare = true;
    return T.bool;
  }

  // ── スレッド（ADR-048 段階 1） ───────────────────────────────────────────────

  /**
   * thread・mutex・lock_guard・unique_lock・atomic・chrono の時間の変数の宣言。写せないもの（thread・mutex・lock・atomic）は、
   * 作る式（thread t = thread(f);）か直接の初期化（thread t(f);）だけ。d.syncArgs に作る引数を置く
   */
  threadDecl(d, decl) {
    if (d.ctype.c) return this.pthreadDecl(d, decl);   // C の pthread_mutex_t・pthread_cond_t（ADR-048 段階 3）
    let t = d.ctype;
    const name = d.id.name;
    let args = d.ctorArgs ?? [];
    let adopt = null;   // 値をそのまま受け取る式（段階 2：async(f)・p.get_future()・std::move(t)・auto t = thread(f)）
    const movable = t.kind === 'thread' || t.kind === 'future';
    if (d.init) {
      const i = d.init;
      const isMove = i.type === 'CallExpression' && i.callee.type === 'Identifier' && i.callee.name === 'move';
      if (i.syncArgs !== undefined && movable) adopt = i;   // auto t = thread(f);（auto で受けた。検査は済んでいる）
      else if (i.type === 'ConstructExpression' && sameType(i.ctype, t)) args = i.args;   // thread t = thread(f);（一時的な値から作る。C++17 は写さない）
      else if (isAtomic(t) || (isDuration(t) && isDuration(this.expr(i)))) args = [i];   // atomic<int> c = 0;・auto d = 100ms;（milliseconds d = 5; は g++ もエラー）
      else if (movable && !i.lvalue && sameType(i.ctype ?? this.expr(i), t)) {   // future<int> f = async(g);・thread t2 = std::move(t1);
        adopt = i;
        this.convertible(i, t, i, 'init');
      } else if (isMove) {
        throw this.unsupportedError(`${typeName(t)} の std::move`, i, `std::move of '${gppTypeName(t)}'`);
      } else {
        const it = this.expr(i);
        if (sameType(it, t) && i.lvalue) throw this.error(`${typeName(t)} は写せません（${this.sourceOf(i)} をもう 1 つ作ることはできません${movable || t.kind === 'promise' ? '。移すときは std::move を使います' : ''}）`, i, syncCopyText(t));
        throw this.error(`${typeName(it)} の値を ${typeName(t)} の変数 ${name} に入れることはできません${isDuration(t) ? `（${typeName(t)}(${this.sourceOf(i)}) と書きます）` : ''}`, i, `conversion from '${gppTypeName(it)}' to non-scalar type ${syncQuoted(t)} requested`);
      }
    }
    if (isAtomic(t) && args.length === 1 && isAtomic(this.expr(args[0])) && args[0].lvalue) {
      throw this.error(`${typeName(t)} は写せません`, args[0], `use of deleted function 'std::atomic<${gppTypeName(t.of)}>::atomic(const std::atomic<${gppTypeName(t.of)}>&)'`);
    }
    if (t.kind === 'lock' && t.scoped && t.n === null) {   // scoped_lock lk(a, b);（C++17 の引数からの推論）
      if (!args.length || !args.every(a => this.expr(a)?.kind === 'mutex' && a.lvalue)) {
        throw this.error(`scoped_lock には mutex の変数を渡します`, d, 'class template argument deduction failed:');
      }
      d.ctype = t = scopedLockType(args.length);
    }
    if (adopt && t.kind === 'thread' && !adopt.syncArgs && adopt.callee?.cppFunc !== 'move') throw this.unsupportedError(`${typeName(t)} を返す関数`, adopt, `a function returning '${gppTypeName(t)}'`);
    d.binding = { kind: 'var', type: t, name, loc: d.id.loc, local: !!this.fn, isStatic: !!decl.static, isConst: !!d.isConst, syncInit: args.length > 0 || !!adopt };
    this.declare(name, d.binding, d);
    d.syncArgs = adopt ? null : this.syncArgs(t, args, d);
    d.syncAdopt = adopt;
    d.syncNodes = adopt ? [adopt] : args;   // 作る引数の式（注意の検査がたどる。notices.js）
    d.ctorArgs = null;
    d.init = null;
  }

  /**
   * C の pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;・pthread_cond_t cv;（ADR-048 段階 3）。初期化子は PTHREAD_…_INITIALIZER だけ。
   * 関数の中で初期化子を書かなかったものは、pthread_mutex_init・pthread_cond_init を呼ぶまで使えない（d.pthreadUninit。評価器が確かめる）
   */
  pthreadDecl(d, decl) {
    const t = d.ctype;
    const want = t.kind === 'mutex' ? 'PTHREAD_MUTEX_INITIALIZER' : 'PTHREAD_COND_INITIALIZER';
    const i = d.init;
    if (i && !(i.type === 'Identifier' && i.name === want && !this.lookup(want))) {
      if (i.type === 'Identifier' && /^PTHREAD_\w+_INITIALIZER$/.test(i.name)) throw this.error(`${typeName(t)} の初期化には ${want} を使います`, i, `incompatible types when initializing type '${typeName(t)}'`);
      throw this.unsupportedError(`${typeName(t)} を ${want} のほかの値で初期化すること（写すことは POSIX が決めていません）`, i, `initializing a '${typeName(t)}' from another value`);
    }
    d.binding = { kind: 'var', type: t, name: d.id.name, loc: d.id.loc, local: !!this.fn, isStatic: !!decl.static, isConst: !!d.isConst, syncInit: !!i };
    this.declare(d.id.name, d.binding, d);
    d.pthreadUninit = !i && !!this.fn && !decl.static;
    d.syncArgs = [];
    d.syncAdopt = null;
    d.syncNodes = [];
    d.ctorArgs = null;
    d.init = null;
  }

  /** thread(f, 1)・chrono::milliseconds(100)：一時的な値を作る式（mutex・lock の一時的な値はまだ） */
  threadConstruct(e) {
    const t = e.ctype;
    if (!isThreadType(t) && !isDuration(t)) throw this.unsupportedError(`${typeName(t)} の一時的な値`, e, `a temporary '${gppTypeName(t)}'`);
    e.syncArgs = this.syncArgs(t, e.args, e);
    return t;
  }

  /** 型 t の値を args から作る（宣言と作る式）。返す物：thread は { callable, args }（引数がなければ null）、ほかは args */
  syncArgs(t, args, at) {
    const ctorErr = () => {
      const n = t.kind === 'lock' ? (t.scoped ? 'scoped_lock' : t.guard ? 'lock_guard' : 'unique_lock') : t.kind === 'condvar' ? 'condition_variable' : t.kind;
      return this.error(`${typeName(t)} の作り方が正しくありません`, at, `no matching function for call to '${gppTypeName(t)}::${n}(${args.map(a => gppTypeName(decay(a.ctype ?? this.expr(a)))).join(', ')})'`);
    };
    const mutexArg = (a) => this.expr(a)?.kind === 'mutex' && a.lvalue;
    switch (t.kind) {
      case 'thread': return args.length ? this.threadArgs(args, at) : null;
      case 'mutex': case 'condvar': case 'future': case 'promise':   // 段階 2：condition_variable cv;・future<int> f;（空）・promise<int> p;
        if (args.length) throw ctorErr();
        return [];
      case 'lock': {
        if (t.scoped) {   // scoped_lock lk(a, b);（段階 2）
          if (!args.length || args.length !== t.n || !args.every(mutexArg)) throw ctorErr();
          return args;
        }
        if (!t.guard && args.length === 2 && (args[1].ctype ?? this.expr(args[1])) === T.deferLock) {   // unique_lock<mutex> lk(m, defer_lock);（段階 2）
          if (!mutexArg(args[0])) throw ctorErr();
          return args;
        }
        if (args.length !== 1) throw args.length ? this.unsupportedError(`${typeName(t)} の 2 つ目の引数（defer_lock など）`, at, `std::${t.guard ? 'lock_guard' : 'unique_lock'} with a lock tag`) : t.guard ? ctorErr() : this.unsupportedError('mutex を渡さない unique_lock', at, 'a std::unique_lock without a mutex');
        const mt = this.expr(args[0]);
        if (mt?.kind !== 'mutex' || !args[0].lvalue) throw ctorErr();
        return args;
      }
      case 'atomic': {
        if (args.length > 1) throw ctorErr();
        if (args.length) { this.rvalue(args[0]); this.convertible(args[0], t.of, args[0], 'init'); }
        return args;
      }
      case 'duration': {
        if (args.length !== 1) throw ctorErr();
        const a = this.rvalue(args[0]);
        if (isDuration(a)) {   // milliseconds ms = 2s;（細かい単位へは変換できる。粗い単位へは duration_cast が要る）
          if (a.ms < t.ms) throw this.error(`${typeName(a)} の値を ${typeName(t)} にすると端数が切り捨てられるので、そのままでは入れられません（duration_cast を使います）`, args[0], `conversion from '${gppTypeName(a)}' to non-scalar type '${gppTypeName(t)}' requested`);
          return args;
        }
        if (!isInteger(a)) throw ctorErr();
        return args;
      }
    }
    throw ctorErr();
  }

  /**
   * std::thread t(f, 1, std::ref(x))：最初の引数は呼ぶ関数（関数の名前・ラムダ式・関数へのポインタ）。残りは関数の引数に写して渡す
   * （参照の引数には std::ref(x) で渡す）。合わなければ g++ と同じく static assertion の誤り
   */
  threadArgs(args, at, who = 'thread') {
    const [c, ...rest] = args;
    if (c.type === 'UnaryExpression' && c.operator === '&' && c.argument.type === 'Identifier' && c.argument.qualifier) {
      throw this.unsupportedError(`メンバー関数を std::${who} に渡すこと（ラムダ式で包みます：${who === 'thread' ? 'thread t' : 'auto f = async'}([&obj] { ${who === 'thread' ? '' : 'return '}obj.${c.argument.name}(); });）`, c, `passing a member function to std::${who}`);
    }
    // std::async（段階 2）：g++ は、呼べない組み合わせの async を、多重定義の候補がないと言う
    const bad = () => this.error(`std::${who} に渡した関数と引数が合いません（引数の数・型を確かめます。参照の引数には std::ref(x) で渡します）`, at,
      who === 'thread' ? 'static assertion failed: std::thread arguments must be invocable after conversion to rvalues' : `no matching function for call to 'async(${at.arguments.map(a => this.argText(a)).join(', ')})'`);
    const types = rest.map(a => {
      if (a.type === 'CallExpression' && a.callee.type === 'Identifier' && (a.callee.name === 'ref' || a.callee.name === 'cref') && (a.callee.std || this.ast.usingStd || a.callee.usingStd) && !this.lookup(a.callee.name)) {
        if (a.arguments.length !== 1) throw this.error(`${a.callee.name} には変数を 1 つ渡します`, a, `no matching function for call to '${a.callee.name}(${a.arguments.map(x => gppTypeName(decay(this.expr(x)))).join(', ')})'`);
        const x = a.arguments[0];
        const xt = this.expr(x);
        if (!x.lvalue) throw this.error(`${a.callee.name} には変数を渡します`, a, `use of deleted function 'void std::${a.callee.name}(const _Tp&&) [with _Tp = ${gppTypeName(decay(xt))}]'`);
        a.threadRef = a.callee.name;
        return { ref: a.callee.name, t: xt };
      }
      const t = this.rvalue(a);
      if (isSyncType(t) && !isAtomic(t)) {   // promise を渡す（段階 2）：std::move(p) で移す。写せない
        if (a.lvalue) this.convertible(a, t, a, 'arg');
        if (a.type === 'CallExpression' && a.callee.cppFunc === 'move') a.moveConsume = true;
      }
      return { ref: null, t };
    });
    let fn;
    if (c.type === 'Identifier' && this.lookup(c.name)?.kind === 'func') {
      const info = this.lookup(c.name);
      const ovs = info.overloads?.length ? info.overloads : [{ type: info.type, key: c.name }];
      if (ovs.length !== 1) throw this.unsupportedError(`多重定義した関数 ${c.name} を std::thread に渡すこと`, c, `passing an overloaded function to std::thread`);
      this.expr(c);
      c.fnKey = ovs[0].key ?? c.name;
      c.overloadSet = null;
      fn = { kind: 'function', key: c.fnKey, params: ovs[0].type.params, ret: ovs[0].type.ret };
    } else {
      const ct = this.rvalue(c);
      if (isPointer(ct) && isFunc(ct.to)) fn = { kind: 'pointer', params: ct.to.params, ret: ct.to.ret };
      else if (ct?.kind === 'closure') fn = { kind: 'closure', params: ct.fn.params, ret: ct.fn.ret };
      else if (isStruct(ct) && ct.cls && this.methodOwner(ct, 'operator()')) throw this.unsupportedError(`関数オブジェクト（${typeName(ct)}）を std::${who} に渡すこと（ラムダ式で包みます）`, c, `passing a function object to std::${who}`);
      else throw bad();
    }
    if (fn.params.length !== rest.length) throw bad();
    fn.params.forEach((p, i) => {
      const { ref, t } = types[i];
      if (isRef(p) && !p.isConst) { if (ref !== 'ref' || !sameType(p.to, decay(t))) throw bad(); return; }
      const want = isRef(p) ? p.to : p;
      const have = ref ? decay(t) : t;
      if (!(sameType(want, have) || (isArith(want) && isArith(have)) || (isStringType(want) && (isStringType(have) || (isPointer(have) && isCharType(have.to)))))) throw bad();
      if (!ref) rest[i].threadParam = p;
    });
    return { fn, args: rest, callable: c };
  }

  /** this_thread::sleep_for(100ms)（ADR-048）。ref・cref は std::thread の引数の中だけ。std::async・std::lock は段階 2 */
  threadFunc(e, name) {
    if (name === 'ref' || name === 'cref') throw this.unsupportedError(`std::thread の引数のほかでの std::${name}`, e, `std::${name} outside the arguments of std::thread`);
    if (name === 'async') return this.asyncCall(e);
    if (name === 'lock') return this.lockCall(e);
    // std::this_thread は <thread> だけにある（<mutex>・<chrono> にはない。g++ 13 で確かめた）
    if (!['thread', 'future'].some(h => this.ast.includes.includes(h))) throw this.error(`std::${name} を使うには #include <thread> が必要です`, e.callee, "'std::this_thread' has not been declared");
    if (name !== 'this_thread::sleep_for') throw this.unsupportedError(`std::${name}`, e, `std::${name}`);
    if (e.arguments.length !== 1) throw this.error('sleep_for には時間を 1 つ渡します', e, `no matching function for call to 'sleep_for(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    const t = this.rvalue(e.arguments[0]);
    if (!isDuration(t)) throw this.error(`sleep_for には時間（100ms・std::chrono::milliseconds(100) など）を渡します（${typeName(t)} の値は渡せません）`, e.arguments[0], `no matching function for call to 'sleep_for(${gppTypeName(t)})'`);
    e.callee.cppFunc = 'sleep_for';
    e.callee.ctype = func(T.void, []);
    return T.void;
  }

  /**
   * std::async(f, 1)・async(launch::deferred, f)（ADR-048 段階 2）：関数と引数は std::thread と同じ。戻り値は future<関数の戻り値の型>。
   * ★9 案 a：起動の仕方を書かなければ、新しいスレッドで動かす（libstdc++ と同じ）
   */
  asyncCall(e) {
    if (!this.ast.includes.includes('future')) throw this.error('std::async を使うには #include <future> が必要です', e.callee, e.callee.std ? "'async' is not a member of 'std'" : "'async' was not declared in this scope");
    const args = e.arguments;
    const lit = args[0]?.ctype === T.launch && args[0].type === 'Literal';
    const rest = lit ? args.slice(1) : args;
    if (!rest.length) throw this.error('std::async には、呼ぶ関数を渡します', e, `no matching function for call to 'async(${args.map(a => gppTypeName(decay(a.ctype ?? this.expr(a)))).join(', ')})'`);
    const info = this.threadArgs(rest, e, 'async');
    const ret = info.fn.ret ?? T.void;
    if (isRef(ret) || isSyncType(ret) || isArray(ret)) throw this.unsupportedError(`${typeName(ret)} を返す関数の std::async`, e, `std::async of a function returning '${gppTypeName(ret)}'`);
    e.asyncCall = { policy: lit && args[0].value === 2 ? 'deferred' : 'async', ...info };
    e.nodiscardText = this.asyncNodiscard(lit, rest, info, ret);   // 受け取らない async(f); の注意（notices.js）
    const ft = futureType('future', ret);
    e.callee.cppFunc = 'async';
    e.callee.ctype = func(ft, []);
    return ft;
  }

  /**
   * 結果を受け取らない async(f); に g++ が出す警告（-Wunused-result）の文面。std:: の中の名前なので std:: を書かない。
   * 関数の名前（int (&)(int)）・ラムダ式（main()::<lambda()>）と、数・文字列リテラルの引数は g++ と同じ（tests/cpp-cases で比べる）
   */
  asyncNodiscard(lit, rest, info, ret) {
    const g = (t) => gppTypeName(t).replace(/\bstd::/g, '');
    const sig = (ft, k) => `${g(ft.ret)} (${k})(${ft.params.map(g).join(', ')})`;
    const c = rest[0];
    let fnArg, fnDecay;
    if (info.fn.kind === 'function') {
      const ft = func(info.fn.ret, info.fn.params);
      fnArg = sig(ft, '&');
      fnDecay = sig(ft, '*');
    } else if (info.fn.kind === 'closure') {
      let outer = this.fn;
      while (outer?.lambda) outer = outer.outerFn;
      fnDecay = `${outer?.id.name ?? ''}(${(outer?.params ?? []).map(p => g(p.ctype)).join(', ')})::<lambda(${info.fn.params.map(g).join(', ')})>`;
      fnArg = c.lvalue ? `${fnDecay}&` : fnDecay;
    } else {
      fnDecay = g(c.ctype ?? this.expr(c));
      fnArg = c.lvalue ? `${fnDecay}&` : fnDecay;
    }
    const args = rest.slice(1).map(a => (a.isString && isArray(a.ctype) ? `const char (&)[${a.ctype.length}]` : `${g(decay(a.ctype ?? this.expr(a)))}${a.lvalue ? '&' : ''}`));
    return `ignoring return value of 'std::future<typename std::__invoke_result<typename std::decay<_Tp>::type, typename std::decay<_Args>::type ...>::type> std::async(${lit ? 'launch, ' : ''}_Fn&&, _Args&& ...) `
      + `[with _Fn = ${fnArg}; _Args = {${args.join(', ')}}; typename __invoke_result<typename decay<_Tp>::type, typename decay<_Args>::type ...>::type = ${g(ret)}; typename decay<_Tp>::type = ${fnDecay}]', declared with attribute 'nodiscard'`;
  }

  /** g++ が「no matching function for call to 'async(…)'」に書く引数の型（関数の名前は int (&)(int)、文字列リテラルは const char [2]、変数は int&） */
  argText(a) {
    const info = a.type === 'Identifier' ? this.lookup(a.name) : null;
    if (info?.kind === 'func' && isFunc(info.type)) return `${gppTypeName(info.type.ret)} (&)(${info.type.params.map(p => gppTypeName(p)).join(', ')})`;
    const t = a.ctype ?? this.expr(a);
    if (a.isString && isArray(t)) return `const char [${t.length}]`;
    return `${gppTypeName(decay(t))}${a.lvalue ? '&' : ''}`;
  }

  /** std::lock(a, b)（段階 2）：2 つ以上の mutex を、デッドロックを避ける手順でまとめて lock する（unique_lock の defer_lock と組で使う） */
  lockCall(e) {
    if (!['mutex', 'future'].some(h => this.ast.includes.includes(h))) throw this.error('std::lock を使うには #include <mutex> が必要です', e.callee, e.callee.std ? "'lock' is not a member of 'std'" : "'lock' was not declared in this scope");
    const args = e.arguments;
    const ok = args.length >= 2 && args.every(a => { const t = this.expr(a); return a.lvalue && (t?.kind === 'mutex' || (t?.kind === 'lock' && !t.guard)); });
    if (!ok) throw this.error('std::lock には、mutex（か unique_lock）を 2 つ以上渡します', e, `no matching function for call to 'lock(${args.map(a => `${gppTypeName(decay(a.ctype ?? this.expr(a)))}${a.lvalue ? '&' : ''}`).join(', ')})'`);
    for (const a of args) if (this.readOnly(a)) throw this.discardsError(a, 'lock', e);
    e.lockAll = true;
    e.callee.cppFunc = 'lock';
    e.callee.ctype = func(T.void, []);
    return T.void;
  }

  /** c = 5・c += 2（atomic。ADR-048）：ひとまとまりの操作。* / % などはない（fetch_add などだけ） */
  atomicAssign(e, lt, rt) {
    const op = e.operator;
    if (op !== '=' && !['+=', '-=', '&=', '|=', '^='].includes(op)) throw this.error(`atomic の変数には ${op} を使えません（+= -= &= |= ^= が使えます）`, e, `no match for 'operator${op}' (operand types are '${gppTypeName(lt)}' and '${gppTypeName(rt)}')`);
    if (op !== '=' && lt.of === T.bool) throw this.error(`atomic<bool> には ${op} を使えません`, e, `no match for 'operator${op}' (operand types are '${gppTypeName(lt)}' and '${gppTypeName(rt)}')`);
    if (op === '=') this.convertible(e.right, lt.of, e, 'assign');
    else e.opType = this.binaryType(op.slice(0, -1), lt.of, rt, e);
    e.atomicOp = true;
    return lt.of;
  }

  /** t.join()・m.lock()・lk.unlock()・c.load()・c.fetch_add(1)・d.count()（ADR-048） */
  syncMethod(e, t) {
    const name = e.callee.property.name;
    const args = e.arguments;
    const obj = e.callee.object;
    const cls = gppTypeName(t).slice(5);
    if (t.kind === 'condvar' && name === 'wait') return this.cvWaitCheck(e);   // 段階 2
    const sigs = {
      thread: { join: [0, T.void], detach: [0, T.void], joinable: [0, T.bool] },
      mutex: { lock: [0, T.void], unlock: [0, T.void], try_lock: [0, T.bool] },
      lock: t.guard ? {} : { lock: [0, T.void], unlock: [0, T.void], try_lock: [0, T.bool], owns_lock: [0, T.bool] },
      atomic: { load: [0, t.of], store: [1, T.void], exchange: [1, t.of], ...(t.of === T.bool ? {} : { fetch_add: [1, t.of], fetch_sub: [1, t.of] }) },
      duration: { count: [0, T.long] },
      // 段階 2（ADR-048 の追記）
      condvar: { notify_one: [0, T.void], notify_all: [0, T.void] },
      future: { get: [0, t.of], wait: [0, T.void], valid: [0, T.bool] },
      promise: { get_future: [0, t.of && futureType('future', t.of)], set_value: [t.of === T.void ? 0 : 1, T.void] },
    }[t.kind];
    const real = { thread: ['get_id', 'native_handle', 'swap', 'hardware_concurrency'], mutex: ['native_handle'], lock: t.guard ? [] : ['release', 'mutex', 'swap', 'try_lock_for', 'try_lock_until'],
      atomic: ['compare_exchange_weak', 'compare_exchange_strong', 'is_lock_free', 'fetch_and', 'fetch_or', 'fetch_xor', 'wait', 'notify_one', 'notify_all'], duration: ['zero', 'min', 'max'],
      condvar: ['wait_for', 'wait_until', 'native_handle'], future: ['share', 'wait_for', 'wait_until'],
      promise: ['set_exception', 'set_value_at_thread_exit', 'set_exception_at_thread_exit', 'swap'] }[t.kind];
    if (!sigs[name]) {
      if (real.includes(name)) throw this.unsupportedError(`${typeName(t)} のメソッド ${name}`, e, `std::${cls.replace(/<.*/, '')}::${name}`);
      throw this.error(`${typeName(t)} には ${name} というメソッドはありません`, e.callee.property, `'class std::${cls}' has no member named '${name}'`);
    }
    const [n, ret] = sigs[name];
    if (args.length !== n) throw this.error(`${this.sourceOf(obj)}.${name} の引数の数が合いません`, e, `no matching function for call to 'std::${cls}::${name}(${args.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    if (n) {
      this.rvalue(args[0]);
      if (t.kind === 'promise') {   // p.set_value("a")：g++ は set_value の候補がないと言う
        try { this.convertible(args[0], t.of, args[0], 'arg'); } catch (err) {
          if (!(err instanceof CCompileError) || err.unsupported) throw err;
          throw this.error(`${this.sourceOf(obj)}.set_value には ${typeName(t.of)} の値を渡します`, e, `no matching function for call to 'set_value(${this.argText(args[0])})'`);
        }
      } else this.convertible(args[0], t.of, args[0], 'arg');
    }
    if (t.kind !== 'duration' && !['joinable', 'owns_lock', 'load', 'valid'].includes(name) && this.readOnly(obj)) throw this.discardsError(obj, name, e);
    e.syncMethod = name;
    return ret;
  }

  /**
   * cv.wait(lk)・cv.wait(lk, [&] { return !q.empty(); })（段階 2）：lk は unique_lock の変数。述語は引数のない関数（ラムダ式・関数の名前）で、
   * 本物と同じく while (!述語()) wait(lk); と動く（★8 案 a：偽りの目覚めはないので、述語は notify されるたびに確かめる）
   */
  cvWaitCheck(e) {
    const args = e.arguments;
    const types = () => args.map(a => `${gppTypeName(decay(a.ctype ?? this.expr(a)))}${a.lvalue ? '&' : ''}`).join(', ');
    const lt = args.length ? this.expr(args[0]) : null;
    if (args.length < 1 || args.length > 2 || lt?.kind !== 'lock' || lt.guard || !args[0].lvalue) {
      throw this.error(`wait には unique_lock の変数を渡します（${lt?.kind === 'lock' ? 'lock_guard・scoped_lock では待てません' : 'mutex をそのままでは渡せません'}）`, e,
        `no matching function for call to 'std::condition_variable::wait(${types()})'`);
    }
    if (args[1]) {
      const pt = this.rvalue(args[1]);
      const fn = pt?.kind === 'closure' ? pt.fn : isPointer(pt) && isFunc(pt.to) ? pt.to : null;
      if (!fn) throw this.error('wait の 2 つ目の引数は、待つのをやめる条件を返す関数（ラムダ式）です', args[1], `no match for call to '(${gppTypeName(pt)}) ()'`);
      if (fn.params.length) throw this.error('wait に渡す条件の関数は、引数をとりません', args[1], `no match for call to '(${gppTypeName(pt)}) ()'`);
      if (!isScalar(decay(fn.ret ?? T.void))) throw this.error('wait に渡す条件の関数は、bool を返します', args[1], `could not convert '__p.operator()()' from '${gppTypeName(fn.ret ?? T.void)}' to 'bool'`);
      e.cvPred = pt.kind === 'closure' ? 'closure' : 'pointer';
    }
    if (this.readOnly(e.callee.object)) throw this.discardsError(e.callee.object, 'wait', e);
    e.syncMethod = 'wait';
    return T.void;
  }

  /** p.get()・p.reset()・p.release()・s.use_count()・w.lock()・w.expired()（ADR-046） */
  smartMethod(e, t) {
    const name = e.callee.property.name;
    const args = e.arguments;
    const obj = e.callee.object;
    const has = { unique: ['get', 'reset', 'release'], shared: ['get', 'reset', 'use_count'], weak: ['reset', 'use_count', 'lock', 'expired'] }[t.smart];
    const real = ['swap', 'get_deleter', 'owner_before', 'unique', 'get', 'reset', 'release', 'use_count', 'lock', 'expired'];
    if (!has.includes(name)) {
      if (real.includes(name) && !['get', 'release', 'use_count', 'lock', 'expired', 'reset'].includes(name)) throw this.unsupportedError(`${t.smart}_ptr のメソッド ${name}`, e, `std::${t.smart}_ptr::${name}`);
      throw this.error(`${typeName(t)} には ${name} というメソッドはありません`, e.callee.property, `'class ${gppFull(t)}' has no member named '${name}'`);
    }
    const max = name === 'reset' && t.smart !== 'weak' ? 1 : 0;
    if (args.length > max) throw this.error(`${this.sourceOf(obj)}.${name} の引数の数が合いません`, e, `no matching function for call to '${gppFull(t)}::${name}(${args.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    if ((name === 'reset' || name === 'release') && this.readOnly(obj)) throw this.discardsError(obj, name, e);
    e.smartMethod = name;
    if (name === 'reset' && args[0]) {
      args[0].smartDirect = true;
      this.rvalue(args[0]);
      this.convertible(args[0], t, args[0], 'arg');
    }
    if (name === 'get' || name === 'release') return ptr(t.of);
    if (name === 'use_count') return T.long;
    if (name === 'expired') return T.bool;
    if (name === 'lock') { e.smartTemp = true; return smartType('shared', t.of); }
    return T.void;
  }

  /** std::move(x)（ADR-046）：x を右辺値にする。値で受け取る所（初期化・代入・値の引数・push_back）が x から移す */
  moveCall(e) {
    if (e.arguments.length !== 1) throw this.error('move には値を 1 つ渡します', e, `no matching function for call to 'move(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    const a = e.arguments[0];
    const t = this.rvalue(a);
    if (isStruct(t) || isArray(this.expr(a))) throw this.unsupportedError(`${isStruct(t) ? 'クラスのオブジェクト' : '配列'}の std::move（スマートポインタ・string・vector などに使えます）`, e, `std::move of '${gppTypeName(t)}'`);
    e.callee.cppFunc = 'move';
    e.callee.ctype = func(t, []);
    if (!a.lvalue) return t;
    if (this.readOnly(a)) e.moveConst = true;   // const の変数は移せない（写す。unique_ptr なら写せない誤り）
    if (e.moveConst && t.smart === 'unique') {
      const o = gppTypeName(t.of);
      throw this.error(`const の unique_ptr ${this.sourceOf(a)} は move で移せません`, e, `use of deleted function 'std::unique_ptr<_Tp, _Dp>::unique_ptr(const std::unique_ptr<_Tp, _Dp>&) [with _Tp = ${o}; _Dp = std::default_delete<${o}>]'`);
    }
    return t;
  }

  /** unique_ptr・shared_ptr の vector を写す（ADR-046）：unique_ptr は g++ と同じく写せない、shared_ptr はまだ */
  smartVectorCopy(t, at) {
    let et = t;
    while (isVector(et)) et = et.of;
    if (isSmart(et) && et.smart === 'unique') throw this.error(`unique_ptr の ${typeName(t)} は写せません（移すときは move を使います）`, at, 'static assertion failed: result type must be constructible from input type');
    if (isSmart(et) && et.smart === 'shared') throw this.unsupportedError(`shared_ptr の ${typeName(t)} を写すこと`, at, 'copying a vector of std::shared_ptr');
    if (isStruct(et)) this.smartFieldCopy(et, at);
  }

  /** unique_ptr を持つクラス（フィールド・その配列・vector）を写す（ADR-046）：g++ と同じく、写すコンストラクタが消されている */
  smartFieldCopy(st, at) {
    if (!isStruct(st) || !st.fields || userCopyCtor(st)) return;
    const uniq = (t) => (isSmart(t) && t.smart === 'unique') || ((isArray(t) || isVector(t)) && uniq(t.of)) || (isStruct(t) && t.fields?.some(f => uniq(f.type)));
    const shared = (t) => (isSmart(t) && t.smart === 'shared') || ((isArray(t) || isVector(t)) && shared(t.of)) || (isStruct(t) && t.fields?.some(f => shared(f.type)));
    if (st.fields.some(f => uniq(f.type))) {
      const n = gppTypeName(st);
      throw this.error(`${typeName(st)} には unique_ptr のフィールドがあるので、写すことはできません（移すときは move を使います）`, at, `use of deleted function '${n}::${st.tag}(const ${n}&)'`);
    }
    if (st.fields.some(f => shared(f.type))) throw this.unsupportedError(`shared_ptr のフィールドのあるクラス（${typeName(st)}）を写すこと`, at, 'copying a class with a std::shared_ptr member');
    const sync = (t) => isSyncType(t) || ((isArray(t) || isVector(t)) && sync(t.of)) || (isStruct(t) && t.fields?.some(f => sync(f.type)));   // ADR-048
    if (st.fields.some(f => sync(f.type))) {
      const n = gppTypeName(st);
      throw this.error(`${typeName(st)} には mutex・atomic・thread のフィールドがあるので、写すことはできません`, at, `use of deleted function '${n}::${st.tag}(const ${n}&)'`);
    }
  }

  /**
   * 呼び出しの結果の型（Phase 8。参照を返す関数）：参照を返すなら、呼び出しは参照の先の変数（左辺値）になる。
   * ostream & を返す関数（operator<<）は、これまでどおりストリームの値
   */
  callResult(e, ret) {
    if (isRef(ret) && !isStream(ret.to)) { e.refReturn = true; e.lvalue = true; if (ret.isConst) e.refConst = true; return ret.to; }
    return isRef(ret) ? ret.to : ret;
  }

  /** sort で並べるクラス：コピーのコンストラクタ・デストラクタを書いたクラスは、ライブラリが作るコピーの呼び出しを本物どおりに見せられない */
  sortableClass(e, elem) {
    if (isStruct(elem) && (this.needsDtor(elem) || this.methodOwner(elem, 'operator=') || this.ctorsOf(elem)?.some(o => o.type.params.length === 1 && isRef(o.type.params[0]) && sameType(o.type.params[0].to, elem)))) {
      const err = this.error(`コピーのコンストラクタ・デストラクタのあるクラス（${typeName(elem)}）の sort は、まだ対応していません`, e, `std::sort of a class with a user-declared copy constructor or destructor is not supported yet`);
      err.unsupported = true;
      throw err;
    }
  }

  /**
   * 比べ方の関数を渡さない sort のクラスの要素：operator<（メンバーかふつうの関数）で比べる（libstdc++ と同じ。Phase 7c）。
   * なければ false（呼んだ側が g++ と同じ文面で止める）
   */
  lessOperator(e, elem) {
    const a = { type: 'Identifier', ctype: elem, lvalue: true, loc: e.loc };
    const pick = (args, ovs) => { try { return ovs.length ? this.pickOverload(args, ovs, 'operator<', e) : null; } catch { return null; } };
    const mo = this.methodOwner(elem, 'operator<');
    const m = mo && pick([a], mo.cls.ovs.get('operator<').filter(ov => ov.type.params.length === 1));
    const free = this.globals.get('operator<');
    const f = !m && free?.kind === 'func' ? pick([a, a], (free.overloads ?? []).filter(ov => ov.type.params.length === 2)) : null;
    const ov = m ?? f;
    if (!ov) return false;
    this.sortableClass(e, elem);
    e.compare = { kind: 'operator', key: ov.key ?? 'operator<', owner: m ? mo : null, params: ov.type.params };
    return true;
  }

  /** auto x = 式;・auto &r = 変数;（初期化子の型。配列は先頭のポインタ、const・参照は外す。ADR-009 の追記 5a） */
  deduceAuto(d) {
    // auto v = {1, 2, 3};（std::initializer_list<int> になる。XR-085）：まだ（vector<int> v = {1, 2, 3}; と書ける）
    if (d.init?.initList || d.init?.type === 'ArrayExpression') throw this.unsupportedError(`auto の変数を { … } で初期化すること（vector<int> ${d.id.name} = { … }; のように型を書きます）`, d, 'initializing an auto variable from a braced list (std::initializer_list)');
    if (!d.init || d.init.initList) throw this.error(`auto の変数 ${d.id.name} には、型を決める初期化子が要ります`, d, `declaration of 'auto ${d.id.name}' has no initializer`);
    const t = this.expr(d.init);
    if (d.init.adapterMethod === 'insert' && t === T.void) {   // auto r = s.insert(x);（set の insert の戻り値はまだ。ADR-042 で見つけた）
      throw this.unsupportedError('set の insert の戻り値（入ったかどうかは、入れる前に s.count(x) で調べます）', d.init, "the return value of std::set::insert");
    }
    const fnRef = d.init.type === 'UnaryExpression' && d.init.operator === '&' ? d.init.argument : d.init;
    if (fnRef.overloadSet) throw this.error(`多重定義した関数 ${fnRef.name} は、auto では型が決まりません（関数へのポインタの型を書きます）`, d.init, `unable to deduce 'auto' from '${this.sourceOf(d.init)}'`);
    d.ctype = isRef(d.ctype) ? ref(t, d.ctype.isConst) : isIter(t) ? iterType(t.cont, t.isConst) : decay(t);   // auto は名前を落とす（g++ の文面。ADR-038）
  }

  /**
   * vector の初期化（ADR-009 の追記 5c）：vector<int> v;・v(n)・v(n, 値)・v(w)・v = w・v = {1, 2}・v{1, 2}・vector<int>(n)。
   * { kind: 'empty' | 'count' | 'list' | 'copy', … } を返す（実行が作る）
   */
  vectorInit(vt, args, brace, init, at) {
    if (isAdapter(vt)) return this.adapterInit(vt, args, brace, init, at);   // ADR-034
    if (init?.type === 'ConstructExpression' && sameType(init.ctype, vt)) { args = init.args; brace = init.brace; init = null; }
    if (init?.initList || (args && brace)) {
      const items = init?.initList ? init.elements : args;
      for (const e of items) this.initializer(e, vt.of, at);
      return { kind: 'list', items };
    }
    if (init) {
      this.expr(init);
      this.convertible(init, vt, init, 'init');
      if (init.type === 'CallExpression') init.prvalueConsumed = true;   // vector<C> v = f();：返り値をそのまま使う（ADR-047）
      return { kind: 'copy', from: init };
    }
    if (!args?.length) return { kind: 'empty' };
    const t0 = this.rvalue(args[0]);
    if (args.length === 1 && isVector(t0)) {
      this.convertible(args[0], vt, args[0], 'init');
      if (args[0].type === 'CallExpression') args[0].prvalueConsumed = true;   // ADR-047
      return { kind: 'copy', from: args[0] };
    }
    const kind = vt.deque ? 'deque' : 'vector';
    if (args.length === 2 && isIter(t0)) {   // (first, last)：vector・deque のイテレーターの範囲から作る（ADR-043）
      const t1 = this.rvalue(args[1]);
      if (isRandomIter(t0) && isRandomIter(t1) && t0.cont !== T.string && sameType(t0.cont, t1.cont) && sameType(t0.to, vt.of)) {
        return { kind: 'range', first: args[0], last: args[1] };
      }
      if (isIter(t1)) throw this.unsupportedError(`${typeName(t0.cont)} のイテレーターの範囲から ${typeName(vt)} を作ること（同じ要素の型の vector・deque の範囲が使えます）`, at, `constructing '${gppTypeName(vt)}' from an iterator range of '${gppTypeName(t0.cont)}'`);
    }
    if (!isInteger(t0) || args.length > 2) {
      throw this.error(`${kind} の ( ) には、要素の数（と、入れる値）か、範囲（v.begin(), v.end()）を書きます`, at, `no matching function for call to '${gppTypeName(vt)}::${kind}(${args.map(a => gppTypeName(decay(a.ctype ?? this.expr(a)))).join(', ')})'`);
    }
    if (args[1]) { this.initializer(args[1], vt.of, at); }
    return { kind: 'count', count: args[0], fill: args[1] ?? null, elemCtor: args[1] ? null : this.elemDefaultCtor(vt.of, at) };
  }

  /**
   * vector<C> v(n)・v.resize(n) の要素を作るコンストラクタ（ADR-047）：引数のないコンストラクタ（{ key, defaults }）。
   * コンストラクタを書いていないクラスは { key: null }（フィールドの初期値だけ）。クラスでなければ null
   */
  elemDefaultCtor(et, at) {
    if (!isStruct(et) || !et.cls) return null;
    const ctors = this.ctorsOf(et);
    if (!ctors) return { key: null, defaults: [] };
    const def = ctors.find(o => (o.params ?? []).every(p => p.defaultArg));
    if (!def) throw this.error(`${et.tag} には引数のないコンストラクタがないので、要素を作れません（入れる値も渡します）`, at, `no matching function for call to '${et.tag}::${et.tag}()'`);
    return { key: def.key, defaults: (def.params ?? []).map(p => p.defaultArg) };
  }

  /** map の初期化：空・{{"a", 1}, {"b", 2}}・写す（ADR-009 の追記 5c） */
  mapInit(mt, args, brace, init, at) {
    if (mt.unordered) this.hashable(mt, mt.key, at, !init && !args?.length);   // ADR-040
    // pair のキー（first・second の順に比べる）・構造体のキー（operator< で比べる。使う所で調べる）（ADR-044）
    const userKey = !mt.unordered && isStruct(mt.key) && !isPair(mt.key);
    if (!(isArith(mt.key) || isStringType(mt.key) || pairComparable(mt.key) || userKey)) {
      const err = this.error(`map のキーにできるのは数・文字列・pair です（${typeName(mt.key)} はまだ対応していません）`, at, `std::map with key type '${gppTypeName(mt.key)}' is not supported yet`);
      err.unsupported = true;
      throw err;
    }
    if (init?.initList || (args && brace)) {
      const items = init?.initList ? init.elements : args;
      for (const e of items) {
        if (!e.initList || e.elements.length !== 2) throw this.error('map の初期化子は {キー, 値} の並びにします', e, `could not convert to '${gppTypeName(mt)}'`);
        this.initializer(e.elements[0], mt.key, at);
        this.initializer(e.elements[1], mt.val, at);
      }
      return { kind: 'list', items, compare: userKey && items.length ? this.mapKeyCompare(mt, at) : null };
    }
    if (init) { this.expr(init); this.convertible(init, mt, init, 'init'); return { kind: 'copy', from: init }; }
    if (args?.length) { this.expr(args[0]); this.convertible(args[0], mt, args[0], 'init'); return { kind: 'copy', from: args[0] }; }
    return { kind: 'empty' };
  }

  /** map のメソッド（m.size()・m.count(k)・m.at(k) など。ADR-009 の追記 5c） */
  mapMethod(e, mt) {
    const name = e.callee.property.name;
    const ro = !!this.readOnly(e.callee.object);
    // イテレーター（ADR-038）：begin・end・find・lower_bound・upper_bound。m.erase(it) は次の要素のイテレーターを返す
    if (name === 'erase' && e.arguments.length === 1 && !isBrace(e.arguments[0]) && isIter(this.rvalue(e.arguments[0])) && sameType(decay(e.arguments[0].ctype).cont, mt)) {
      if (ro) throw this.discardsError(e.callee.object, name, e);
      this.convertible(e.arguments[0], iterType(mt, true), e.arguments[0], 'arg');
      e.mapMethod = 'eraseIter';
      return iterType(mt, false, true);
    }
    const iterSigs = {
      begin: [[], iterType(mt, ro, true)], end: [[], iterType(mt, ro, true)], cbegin: [[], iterType(mt, true, true)], cend: [[], iterType(mt, true, true)],
      find: [[mt.key], iterType(mt, ro, true)],
      ...(mt.unordered ? {} : { lower_bound: [[mt.key], iterType(mt, ro, true)], upper_bound: [[mt.key], iterType(mt, ro, true)] }),
    };
    const sigs = {
      ...iterSigs,
      size: [[], T.ulong], empty: [[], T.bool], clear: [[], T.void], count: [[mt.key], T.ulong], erase: [[mt.key], T.ulong],
      at: [[mt.key], mt.val, true],
      ...(mt.unordered ? HASH_SIGS : {}),   // バケツ（ADR-040）
    };
    const sig = sigs[name];
    if (!sig && mt.unordered && !UNORDERED_REAL.includes(name) && !['insert', 'emplace', 'try_emplace', 'insert_or_assign', 'swap', 'equal_range', 'max_size'].includes(name)) {
      throw this.error(`unordered_map には ${name} というメソッドはありません（${Object.keys(sigs).join('・')} が使えます）`, e.callee, `'class ${gppFull(mt)}' has no member named '${name}'`);   // lower_bound など（ADR-040）
    }
    if (!sig) {
      throw this.noStdMethod(mt.unordered ? 'unordered_map' : 'map', `'class ${gppFull(mt)}'`, name, e);
    }
    const [params, ret, lvalue] = sig;
    if ((name === 'clear' || name === 'erase' || name === 'reserve' || name === 'rehash') && this.readOnly(e.callee.object)) throw this.discardsError(e.callee.object, name, e);   // ADR-025
    if (e.arguments.length !== params.length) throw this.error(`m.${name} の引数の数が合いません`, e, `no matching function for call to '${gppTypeName(mt)}::${name}'`);
    e.arguments.forEach((a, i) => this.initializer(a, params[i], e));
    e.mapMethod = name;
    if (['find', 'lower_bound', 'upper_bound', 'count', 'erase', 'at'].includes(name)) e.userCompare = this.mapKeyCompare(mt, e);   // 構造体のキー（ADR-044）
    if (lvalue) e.lvalue = true;
    return ret;
  }

  /**
   * 構造体のキーの map の比べ方（ADR-044）：キーの型の operator<（メンバーの const のものか、ふつうの関数）。set の要素と同じに調べる
   * （g++ と同じく、使う所で調べる。宣言だけなら誤りにしない）。数・文字列・pair のキーは null（組み込みの比べ方）
   */
  mapKeyCompare(mt, at) {
    if (mt.unordered || !isStruct(mt.key) || isPair(mt.key)) return null;
    return this.userCompare({ of: mt.key, adapter: 'map', cmp: 'less', mapKey: true }, at);
  }

  /**
   * queue・stack・priority_queue・set のメソッド（ADR-034）。本物にないメソッドは g++ と同じ誤り（has no member named）、
   * 本物にあるがエンジンにまだないもの（swap・find など）は「まだ対応していません」
   */
  adapterMethod(e, t) {
    const name = e.callee.property.name;
    const A = t.adapter, elem = t.of;
    const sigs = {
      queue: { push: [[elem], T.void], pop: [[], T.void], front: [[], elem, true], back: [[], elem, true] },
      stack: { push: [[elem], T.void], pop: [[], T.void], top: [[], elem, true] },
      priority_queue: { push: [[elem], T.void], pop: [[], T.void], top: [[], elem, true] },   // top は const の参照（readOnly）
      set: {
        insert: [[elem], t.multi ? iterType(t, false, true) : T.void], erase: [[elem], T.ulong], count: [[elem], T.ulong], clear: [[], T.void],   // multiset の insert は入れた要素のイテレーター（ADR-042）
        // イテレーター（ADR-038）：set のイテレーターの指す要素はいつも const
        begin: [[], iterType(t, !!this.readOnly(e.callee.object), true)], end: [[], iterType(t, !!this.readOnly(e.callee.object), true)],
        cbegin: [[], iterType(t, true, true)], cend: [[], iterType(t, true, true)],
        find: [[elem], iterType(t, !!this.readOnly(e.callee.object), true)],
        ...(t.unordered ? HASH_SIGS : { lower_bound: [[elem], iterType(t, !!this.readOnly(e.callee.object), true)], upper_bound: [[elem], iterType(t, !!this.readOnly(e.callee.object), true)] }),   // unordered_set はバケツ（ADR-040）
      },
    }[A];
    if (A === 'set' && name === 'erase' && e.arguments.length === 1 && !isBrace(e.arguments[0]) && isIter(this.rvalue(e.arguments[0])) && sameType(decay(e.arguments[0].ctype).cont, t)) {   // s.erase(it)（ADR-038）
      if (this.readOnly(e.callee.object)) throw this.discardsError(e.callee.object, name, e);
      this.convertible(e.arguments[0], iterType(t, true), e.arguments[0], 'arg');
      e.adapterMethod = 'eraseIter';
      return iterType(t, false, true);
    }
    Object.assign(sigs, { size: [[], T.ulong], empty: [[], T.bool] });
    const real = {   // 本物にあるメンバー関数（C++17）
      queue: ['swap', 'emplace'], stack: ['swap', 'emplace'], priority_queue: ['swap', 'emplace'],
      set: t.unordered ? ['max_size', 'emplace', 'emplace_hint', 'swap', 'extract', 'merge', 'equal_range', ...UNORDERED_REAL]
        : ['begin', 'end', 'cbegin', 'cend', 'rbegin', 'rend', 'crbegin', 'crend', 'max_size', 'emplace', 'emplace_hint', 'swap', 'extract', 'merge',
          'find', 'equal_range', 'lower_bound', 'upper_bound', 'key_comp', 'value_comp', 'get_allocator'],
    }[A];
    this.orderedElem(t, e);
    if (name === 'emplace') {
      const r = this.emplaceBack(e, t);
      e.userCompare = this.userCompare(t, e);   // 比べ方を使う（ADR-036）
      return r;
    }
    const sig = sigs[name];
    if (!sig) {
      if (real.includes(name)) {
        const hint = A === 'set' && ['find', 'lower_bound', 'upper_bound', 'equal_range'].includes(name) ? '（あるかどうかは s.count(x) で調べます）'
          : A === 'set' && /begin|end/.test(name) ? '（要素は範囲 for で順に読みます）' : '';
        const An = t.multi ? 'multiset' : A;   // ADR-042
        throw this.existsButLater(`${An} の ${name}`, e, `the std::${An} member function '${name}'`, hint);
      }
      throw this.error(`${t.unordered ? 'unordered_set' : t.multi ? 'multiset' : A} には ${name} というメソッドはありません（${Object.keys(sigs).join('・')} が使えます）`, e.callee, `'class ${t.unordered ? gppFull(t) : gppTypeName(t)}' has no member named '${name}'`);
    }
    const [params, ret, lvalue] = sig;
    if (['push', 'pop', 'insert', 'erase', 'clear', 'reserve', 'rehash'].includes(name) && this.readOnly(e.callee.object)) {   // ADR-025
      if (A === 'set' && (name === 'insert' || name === 'erase')) {   // set の insert・erase は多重定義があるので、g++ は合うものがない、と書く
        throw this.error(`${this.sourceOf(e.callee.object)} は const の ${t.multi ? 'multiset' : 'set'} なので、中身を書き換える ${name} は使えません`, e,
          `no matching function for call to '${gppTypeName(t)}::${name}(${e.arguments.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')}) const'`);
      }
      throw this.discardsError(e.callee.object, name, e);
    }
    if (e.arguments.length !== params.length) {
      throw this.error(`${this.sourceOf(e.callee.object)}.${name} の引数の数が合いません`, e,
        `no matching function for call to '${gppTypeName(t)}::${name}(${e.arguments.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')})'`);
    }
    e.arguments.forEach((a, i) => {
      this.braceExpr(a, params[i]);   // q.push({1, 2})（ADR-033）
      if (!a.initList && a.type !== 'ConstructExpression') this.rvalue(a);
      try {
        this.initializer(a, params[i], e);
      } catch (err) {
        // 型の合わない値（q.push("a")）：push・insert には多重定義があるので、g++ は合うものがない、と書く（queue などの push は名前だけ）
        if (!(err instanceof CCompileError) || err.unsupported || a.initList || a.type === 'ConstructExpression') throw err;
        const at = a.isString ? `const char [${a.ctype.length}]` : a.lvalue ? `${this.readOnly(a) ? 'const ' : ''}${gppTypeName(a.ctype)}&` : gppTypeName(decay(a.ctype));
        throw this.error(`${typeName(t)} の ${name} には ${typeName(elem)} の値を渡します（${typeName(decay(a.ctype))} は渡せません）`, e,
          `no matching function for call to '${A !== 'set' && permissive(decay(a.ctype), elem) ? '' : `${gppTypeName(t)}::`}${name}(${at})'`);
      }
    });
    // 比べ方を使うメソッド（g++ はここで比べ方を確かめる。ADR-036）
    if ((A === 'priority_queue' && (name === 'push' || name === 'pop')) || (A === 'set' && ['insert', 'erase', 'count', 'find', 'lower_bound', 'upper_bound'].includes(name))) e.userCompare = this.userCompare(t, e);
    e.adapterMethod = name;
    if (lvalue) e.lvalue = true;
    return ret;
  }

  /**
   * priority_queue・set の自分で書いた比べ方（ADR-036）：要素の型の operator<（greater なら operator>）か、比べ方の型の operator()。
   * 比べ方を使う所（push・pop・insert・erase・count・emplace と、範囲・{ } から作るとき）で確かめる（g++ も宣言だけなら誤りにしない。
   * 誤りの文面はライブラリの中のもの）。実行に渡す { kind: 'operator' | 'functor', key, owner, params } を返す（数・文字列・pair の less・greater は null）
   */
  userCompare(t, at) {
    if (!userOrdered(t) && !t.mapKey) return null;   // mapKey：map の構造体のキー（ADR-044）
    const x = t.of, A = t.adapter;
    const tn = typeName(x).replace(/^struct /, '');
    if (isStruct(x) && (this.needsDtor(x) || this.methodOwner(x, 'operator=') || this.ctorsOf(x)?.some(o => o.type.params.length === 1 && isRef(o.type.params[0]) && sameType(o.type.params[0].to, x)))) {
      throw this.unsupportedError(`コピーのコンストラクタ・デストラクタのあるクラス（${tn}）を ${A} に入れること（ライブラリが作るコピーの呼び出しを、本物どおりに見せられません）`, at,
        `std::${A} of a class with a user-declared copy constructor or destructor`);
    }
    // 引数：要素の値・要素への参照（set は const の参照だけ。要素は const のまま比べる）
    const param = (p) => (isRef(p) ? sameType(p.to, x) && (p.isConst || A === 'priority_queue') : sameType(p, x) || (isArith(p) && isArith(x)));
    if (t.cmp?.kind === 'lambda') {   // decltype(cmp)：ラムダ式の比べ方（ADR-037）
      const L = t.cmp.lambda, ft = L.ctype?.fn, cn = lambdaGpp(L), K = gppFull(x);
      if (!ft || ft.params.length !== 2 || !ft.params.every(param) || !(isArith(ft.ret) || ft.ret === T.bool)) {
        throw this.error(`比べ方のラムダ式 ${t.cmp.varName} は、要素（${tn}）を 2 つ受け取って bool を返すようにします（例：[](const ${tn} &a, const ${tn} &b) { return …; }）`, at,
          A === 'priority_queue' ? `no match for call to '(${cn}) (${K}&, ${K}&)'`
            : `no match for call to '(${cn}) (const ${close(`std::_Rb_tree<${K}, ${K}, ${close(`std::_Identity<${K}`)}, ${cn}, ${close(`std::allocator<${K}`)}`)}::key_type&, const ${K}&)'`);
      }
      return { kind: 'closure', params: ft.params };
    }
    if (typeof t.cmp !== 'string') {   // 比べ方の型（struct Cmp { bool operator()(…) const; }）
      const C = t.cmp, cn = gppTypeName(C), K = gppFull(x);
      const mo = this.methodOwner(C, 'operator()');
      const good = (mo ? mo.cls.ovs.get('operator()') : []).filter(ov => ov.type.params.length === 2 && ov.type.params.every(param) && (isArith(ov.type.ret) || ov.type.ret === T.bool));
      if (good.length !== 1) {
        throw this.error(`比べ方の型 ${typeName(C).replace(/^struct /, '')} には、要素（${tn}）を 2 つ受け取って bool を返す operator() を書きます（例：bool operator()(const ${tn} &a, const ${tn} &b) const）`, at,
          A === 'priority_queue' ? `no match for call to '(${cn}) (${K}&, ${K}&)'`
            : `no match for call to '(${cn}) (const ${close(`std::_Rb_tree<${K}, ${K}, ${close(`std::_Identity<${K}`)}, ${cn}, ${close(`std::allocator<${K}`)}`)}::key_type&, const ${K}&)'`);
      }
      const ov = good[0];
      if (A === 'set' && !ov.node?.constMethod) {
        throw this.error(`set の比べ方の型 ${typeName(C).replace(/^struct /, '')} の operator() には const を付けます（bool operator()(…) const。set は比べ方を const のまま呼びます）`, at,
          'static assertion failed: comparison object must be invocable as const');
      }
      if (C.fields.length || this.needsDtor(C) || !this.accessible(mo, ov.access)) {
        throw this.unsupportedError(`フィールド・デストラクタのある比べ方の型、private の operator()（${typeName(C).replace(/^struct /, '')}）`, at, `a comparison type with fields, a destructor or a private operator() for std::${A}`);
      }
      return { kind: 'functor', key: ov.key ?? 'operator()', owner: mo, params: ov.type.params };
    }
    // 要素の型の operator<（less）・operator>（greater）：メンバー（const のもの）か、ふつうの関数
    const op = t.cmp === 'greater' ? 'operator>' : 'operator<';
    const mo = this.methodOwner(x, op);
    const m = mo?.cls.ovs.get(op).find(ov => ov.type.params.length === 1 && param(ov.type.params[0]) && ov.node?.constMethod);
    const free = this.globals.get(op);
    const f = !m && free?.kind === 'func' ? (free.overloads?.length ? free.overloads : [{ type: free.type, key: op }]).find(ov => ov.type.params.length === 2 && ov.type.params.every(param)) : null;
    const ov = m ?? f;
    if (!ov) {
      const nonConst = mo && !m;
      throw this.error(nonConst ? `${tn} の ${op} に const を付けます（${A} は要素を const のまま比べます。bool ${op}(const ${tn} &o) const）`
        : `${tn} には ${A} で使う比べ方がありません（構造体の中に bool ${op}(const ${tn} &o) const を書くか、比べ方の型を書きます）`, at,
        `no match for '${op}' (operand types are 'const ${gppTypeName(x)}' and 'const ${gppTypeName(x)}')`);
    }
    return { kind: 'operator', key: ov.key ?? op, owner: m ? mo : null, params: ov.type.params };
  }

  /**
   * unordered_map のキー・unordered_set の要素の型：std::hash のあるもの（数・文字・bool・string）だけ（ADR-040）。
   * pair・構造体は std::hash がないので g++ は誤りにする（中身のない宣言なら、g++ と同じ「使えない既定のコンストラクタ」の文面。
   * ほかの作り方の文面はまだまねないので「まだ対応していません」）
   */
  hashable(t, k, at, plain) {
    if (isArith(k) || isStringType(k) || hasTparam(k)) return;
    const what = isMap(t) ? 'unordered_map のキー' : 'unordered_set の要素';
    if (plain && (isStruct(k) || isVector(k))) {
      const K = gppFull(k), V = isMap(t) ? close(`std::pair<const ${K}, ${gppFull(t.val)}`) : K;
      throw this.error(`${typeName(k)} には std::hash（ハッシュの値を作る決まり）がないので、${what}にできません（map・set なら使えます）`, at,
        isMap(t) ? `use of deleted function 'std::unordered_map<_Key, _Tp, _Hash, _Pred, _Alloc>::unordered_map() [with _Key = ${K}; _Tp = ${gppFull(t.val)}; _Hash = ${close(`std::hash<${K}`)}; _Pred = ${close(`std::equal_to<${K}`)}; _Alloc = ${close(`std::allocator<${V}`)}]'`
          : `use of deleted function 'std::unordered_set<_Value, _Hash, _Pred, _Alloc>::unordered_set() [with _Value = ${K}; _Hash = ${close(`std::hash<${K}`)}; _Pred = ${close(`std::equal_to<${K}`)}; _Alloc = ${close(`std::allocator<${K}`)}]'`);
    }
    throw this.unsupportedError(`${what}の型 ${typeName(k)}（std::hash のない型。数・文字・string が使えます）`, at, `std::${isMap(t) ? 'unordered_map' : 'unordered_set'} of '${gppTypeName(k)}'`);
  }

  /** priority_queue・set の要素の型：比べられるもの（数・文字列・first と second が比べられる pair）だけ（ADR-034） */
  orderedElem(t, at) {
    if (t.unordered) return this.hashable(t, t.of, at, false);   // unordered_set（ADR-040）
    if (t.adapter !== 'priority_queue' && t.adapter !== 'set') return;
    const x = t.of;
    if (isArith(x) || isStringType(x) || pairComparable(x) || hasTparam(x) || userOrdered(t)) return;   // 構造体・比べ方の型は ADR-036
    throw this.unsupportedError(`${t.adapter} の要素の型 ${typeName(x)}（数・文字列・pair が使えます）`, at, `std::${t.adapter} of '${gppTypeName(x)}'`);
  }

  /**
   * queue・stack・priority_queue・set の初期化（ADR-034）：空・写す・set の {…}・set と priority_queue の (v.begin(), v.end())。
   * { kind: 'empty' | 'list' | 'copy' | 'range', … } を返す（実行が作る）
   */
  adapterInit(t, args, brace, init, at) {
    if (t.unordered) this.hashable(t, t.of, at, !init && !args?.length);   // ADR-040
    this.orderedElem(t, at);
    if (t.cmp?.kind === 'lambda') return this.lambdaAdapterInit(t, args, brace, init, at);
    if (init?.type === 'ConstructExpression' && sameType(init.ctype, t)) { args = init.args; brace = init.brace; init = null; }
    const list = init?.initList ? init : (args && brace) ? { elements: args, loc: at.loc, range: null } : null;
    if (list) {
      const items = list.elements;
      if (t.adapter === 'set') {
        for (const x of items) { this.braceExpr(x, t.of); this.initializer(x, t.of, at); }
        return { kind: 'list', items, compare: this.userCompare(t, at) };
      }
      if (!items.length) return { kind: 'empty' };
      if (items.length === 1 && !items[0].initList && sameType(decay(this.rvalue(items[0])), t)) return { kind: 'copy', from: items[0] };
      const text = list.range ? this.ast.source.slice(list.range[0], list.range[1]) : null;
      throw this.error(`${t.adapter} は { } の値の並びでは作れません（${t.adapter === 'priority_queue' ? 'push' : 'push'} で 1 つずつ入れます）`, list.range ? list : at,
        text ? `could not convert '${text}' from '<brace-enclosed initializer list>' to '${gppTypeName(t)}'`
          : `no matching function for call to '${gppTypeName(t)}::${t.adapter}(<brace-enclosed initializer list>)'`);
    }
    if (init) { this.expr(init); this.convertible(init, t, init, 'init'); return { kind: 'copy', from: init }; }
    if (!args?.length) return { kind: 'empty' };
    if (args.some(a => a.initList)) throw this.unsupportedError(`{ } の並びを ( ) に入れて ${t.adapter} を作ること（push で 1 つずつ入れます）`, at, `constructing std::${t.adapter} from a braced list`);
    if (args.length === 1 && sameType(decay(this.rvalue(args[0])), t)) return { kind: 'copy', from: args[0] };
    // 比べ方のオブジェクトを渡して作る（set<int, Cmp> s(Cmp{})・pq(greater<int>())）はまだ（ADR-036）
    const ct = typeof t.cmp === 'string' ? null : t.cmp;
    if (args.length && (ct && sameType(decay(this.rvalue(args.at(-1))), ct) || decay(this.rvalue(args.at(-1)))?.kind === 'cmp')) {
      throw this.unsupportedError(`比べ方のオブジェクトを渡して ${t.adapter} を作ること（${typeName(t)} の変数は、( ) を書かずに宣言します）`, at, `constructing std::${t.adapter} with a comparison object`);
    }
    const t0 = args.length === 2 ? this.rvalue(args[0]) : null, t1 = args.length === 2 ? this.rvalue(args[1]) : null;
    if ((t.adapter === 'set' || t.adapter === 'priority_queue') && isRandomIter(t0) && isRandomIter(t1) && t0.cont !== T.string && sameType(t0.cont, t1.cont)) {   // (first, last)：vector のイテレーターの範囲（ADR-038）
      if (!sameType(t0.to, t.of)) throw this.unsupportedError(`要素の型の違う vector（${typeName(t0.cont)}）から ${typeName(t)} を作ること`, at, `constructing '${gppTypeName(t)}' from '${gppTypeName(t0.cont)}'`);
      return { kind: 'range', first: args[0], last: args[1], compare: this.userCompare(t, at) };
    }
    throw this.error(`${t.adapter} の ( ) には、写す元の ${t.adapter}${t.adapter === 'set' || t.adapter === 'priority_queue' ? ' か、範囲（v.begin(), v.end()）' : ''}を書きます`, at,
      `no matching function for call to '${gppTypeName(t)}::${t.adapter}(${args.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')})'`);
  }

  /**
   * decltype(cmp) を比べ方にした priority_queue・set の初期化（ADR-037）：C++17 のラムダ式の型は既定のコンストラクタがないので、
   * pq(cmp)・s(cmp) とラムダ式の変数を渡して作る（渡さないと g++ と同じ誤り）。写す（= pq2）もできる。ほかはまだ
   */
  lambdaAdapterInit(t, args, brace, init, at) {
    const L = t.cmp.lambda, A = t.adapter;
    if (init?.type === 'ConstructExpression' && sameType(init.ctype, t)) { args = init.args; brace = init.brace; init = null; }
    if (init && !init.initList) { this.expr(init); this.convertible(init, t, init, 'init'); return { kind: 'copy', from: init }; }
    if (args?.length === 1 && !brace && !args[0].initList) {
      const a = decay(this.rvalue(args[0]));
      if (sameType(a, t)) return { kind: 'copy', from: args[0] };
      if (a?.kind === 'closure' && a.lambda === L) return { kind: 'empty', cmpArg: args[0] };   // 比べ方は使う所で確かめる（g++ と同じ）
    }
    if (!init && !args?.length) {
      throw this.error(`比べ方がラムダ式の ${A} は、${A === 'set' ? 's' : 'pq'}(${t.cmp.varName}) のように、ラムダ式を渡して作ります（C++17 のラムダ式の型は、何も渡さずには作れません）`, at,
        A === 'priority_queue' ? `no matching function for call to '${gppFull(t)}::priority_queue()'` : `use of deleted function '${lambdaGpp(L)}::<lambda>()'`);
    }
    throw this.unsupportedError(`比べ方がラムダ式の ${A} を、( ラムダ式 ) と写す元のほかの形で作ること`, at, `constructing std::${A} with a lambda comparison other than (cmp)`);
  }

  /** vector のメソッド（v.push_back(3)・v.size() など。ADR-009 の追記 5c） */
  vectorMethod(e, vt) {
    const name = e.callee.property.name;
    const elem = vt.of;
    const sigs = {
      size: [[], T.ulong], empty: [[], T.bool], push_back: [[elem], T.void], pop_back: [[], T.void], clear: [[], T.void],
      front: [[], elem, true], back: [[], elem, true], at: [[T.ulong], elem, true], resize: [[T.ulong, elem], T.void, false, 1],
      begin: [[], iterType(vt, !!this.readOnly(e.callee.object), true)], end: [[], iterType(vt, !!this.readOnly(e.callee.object), true)],
      cbegin: [[], iterType(vt, true, true)], cend: [[], iterType(vt, true, true)],   // ADR-038
      reserve: [[T.ulong], T.void], capacity: [[], T.ulong],   // 容量（libstdc++ と同じ増え方。ADR-038）
    };
    if (vt.deque) {   // deque（ADR-043）：先頭に足す・消すメソッドがあり、容量（reserve・capacity）・data はない
      Object.assign(sigs, { push_front: [[elem], T.void], pop_front: [[], T.void] });
      delete sigs.reserve;
      delete sigs.capacity;
      if (['reserve', 'capacity', 'data'].includes(name)) {
        throw this.error(`deque には ${name} というメソッドはありません（${name === 'data' ? '要素は 1 つの続いた領域に並んでいません' : '容量はありません'}）`, e.callee.property, `'class ${gppFull(vt)}' has no member named '${name}'`);
      }
      if (name === 'emplace_front') return this.emplaceBack(e, vt, true);
    } else if (['push_front', 'pop_front', 'emplace_front'].includes(name)) {
      throw this.error(`vector には ${name} というメソッドはありません（先頭に足す・先頭を消すには deque を使うか、insert(v.begin(), x)・erase(v.begin()) と書きます）`, e.callee.property, `'class ${gppFull(vt)}' has no member named '${name}'`);
    }
    if (name === 'emplace_back') return this.emplaceBack(e, vt);   // ADR-033
    if (name === 'erase' || name === 'insert') return this.vectorEdit(e, vt);   // ADR-038
    const sig = sigs[name];
    if (!sig) {
      const kind = vt.deque ? 'deque' : 'vector';
      throw this.noStdMethod(kind, `'class ${gppFull(vt)}'`, name, e);
    }
    const [params, ret, lvalue, min = params.length] = sig;
    if (['push_back', 'pop_back', 'push_front', 'pop_front', 'clear', 'resize', 'reserve'].includes(name) && this.readOnly(e.callee.object)) throw this.discardsError(e.callee.object, name, e);   // ADR-025
    if (e.arguments.length < min || e.arguments.length > params.length) {
      throw this.error(`v.${name} の引数の数が合いません`, e, `no matching function for call to '${gppTypeName(vt)}::${name}(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    }
    e.arguments.forEach((a, i) => {
      this.braceExpr(a, params[i]); this.initializer(a, params[i], e);   // v.push_back({1, 2})（ADR-033）
      if (ownsDtor(params[i]) && a.type === 'CallExpression') a.prvalueConsumed = true;   // 関数の結果の vector から移す（ADR-047）
    });
    if (name === 'resize' && e.arguments.length === 1) e.elemCtor = this.elemDefaultCtor(vt.of, e);   // ADR-047
    e.vectorMethod = name;
    if (lvalue) e.lvalue = true;
    return ret;
  }

  /**
   * v.erase(it)・v.erase(first, last)・v.insert(it, x)・v.insert(it, n, x)（ADR-038）。位置は iterator か const_iterator。
   * 戻り値は iterator。ほかの形（insert(it, first, last)・insert(it, {…})）はまだ
   */
  vectorEdit(e, vt) {
    const name = e.callee.property.name;
    const args = e.arguments;
    const ct = iterType(vt, true);
    if (this.readOnly(e.callee.object)) throw this.discardsError(e.callee.object, name, e);
    const sig = () => `no matching function for call to '${gppTypeName(vt)}::${name}(${args.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')})'`;
    if (!args.length || args.length > (name === 'erase' ? 2 : 3)) throw this.error(`v.${name} の引数の数が合いません`, e, sig());
    const isPos = (a) => { const t = this.rvalue(a); return isIter(t) && sameType(t.cont, vt); };
    if (!isPos(args[0])) throw this.error(`v.${name} の 1 つ目には、この vector の位置（v.begin() + 1 などのイテレーター）を渡します`, args[0], sig());
    if (name === 'erase') {
      if (args[1] && !isPos(args[1])) throw this.error('v.erase の範囲は、2 つのイテレーターで書きます', args[1], sig());
    } else {
      if (args.length === 1) throw this.error('v.insert には、位置と入れる値を渡します', e, sig());
      if (args.length === 3 && isIter(this.rvalue(args[1]))) throw this.unsupportedError('v.insert(位置, first, last)（範囲を入れること）', e, 'std::vector::insert with an iterator range');
      if (args.length === 3) this.convertible(args[1], T.ulong, args[1], 'arg', { index: 2, fn: name });
      const x = args[args.length - 1];
      if (x.type === 'ArrayExpression' || x.initList) throw this.unsupportedError('v.insert(位置, { … })', e, 'std::vector::insert with an initializer list');
      this.braceExpr(x, vt.of);
      this.initializer(x, vt.of, e);
      if (ownsDtor(vt.of) && x.type === 'CallExpression') x.prvalueConsumed = true;   // ADR-047
    }
    args.slice(0, name === 'erase' ? args.length : 1).forEach(a => this.convertible(a, ct, a, 'arg'));
    e.vectorMethod = name;
    return iterType(vt, false, true);
  }

  /** std::string の演算（+ でつなぐ・比べる。ADR-009 の追記 5a） */
  stringBinary(op, a, b, e) {
    const ok = (t) => isStringType(t) || strLike(t);
    e.stringOp = true;
    if (op === '+' && ((isStringType(a) && (ok(b) || isCharType(b))) || (isStringType(b) && (ok(a) || isCharType(a))))) return T.string;
    if (['==', '!=', '<', '>', '<=', '>='].includes(op) && ok(a) && ok(b)) return T.int;
    throw this.error(`${typeName(a)} と ${typeName(b)} には ${op} を使えません`, e,
      `no match for 'operator${op}' (operand types are ${gppQuoted(a)} and ${gppQuoted(b)})`);
  }

  /** std::string のメソッド（s.size()・s.substr(1, 2) など。ADR-009 の追記 5a） */
  stringMethod(e) {
    const name = e.callee.property.name;
    if (['begin', 'end', 'cbegin', 'cend'].includes(name)) {   // s.begin()・s.end()（ADR-038。const の文字列・cbegin は const_iterator）
      if (e.arguments.length) throw this.error(`s.${name} の引数の数が合いません`, e, `no matching function for call to 'std::__cxx11::basic_string<char>::${name}(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
      e.stringMethod = name;
      return iterType(T.string, name.startsWith('c') || !!this.readOnly(e.callee.object), true);
    }
    const m = STRING_METHODS[name];
    if (!m) {
      throw this.noStdMethod('string', "'std::string' {aka 'class std::__cxx11::basic_string<char>'}", name, e);
    }
    const n = e.arguments.length;
    if (n < m.min || n > m.params.length) {
      throw this.error(`s.${name} の引数の数が合いません`, e, `no matching function for call to 'std::__cxx11::basic_string<char>::${name}(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    }
    e.arguments.forEach((a, i) => {
      const p = m.params[i];
      const t = this.rvalue(a);
      if (p === 'text') {
        if (!(isStringType(t) || strLike(t) || isCharType(t))) throw this.error(`s.${name} には文字列か文字を渡します`, a, `no matching function for call to 'std::__cxx11::basic_string<char>::${name}(${gppTypeName(t)})'`);
      } else {
        this.convertible(a, p, a, 'arg', { index: i + 1, fn: name });
      }
    });
    if (m.mutates && this.readOnly(e.callee.object)) {   // const の文字列を書き換えるメソッド（ADR-025）
      if (m.mutates === 'passing') throw this.discardsError(e.callee.object, name, e);
      // 多重定義のあるもの（append）：g++ は、合うものがない、と書く
      const at = (a) => (a.isString ? `const char [${a.ctype.length}]` : a.lvalue ? `${this.readOnly(a) ? 'const ' : ''}${gppTypeName(a.ctype)}&` : gppTypeName(decay(a.ctype)));
      throw this.error(`${this.sourceOf(e.callee.object)} は const の文字列なので、中身を書き換える ${name} は使えません`, e,
        `no matching function for call to 'std::__cxx11::basic_string<char>::${name}(${e.arguments.map(at).join(', ')}) const'`);
    }
    e.stringMethod = name;
    if (m.lvalue) e.lvalue = true;
    return m.ret;
  }

  /** C++ の標準ライブラリの関数（getline・to_string・stoi・stod。ADR-009 の追記 5a） */
  cppFunc(e) {
    const name = e.callee.name;
    const f = CPP_FUNCS[name];
    if (name === 'make_pair' && (e.callee.std || this.ast.usingStd || e.callee.usingStd)) return this.makePair(e);
    // std:: を書かない distance(v.begin(), v.end())・swap(a, b)（引数が std の型なら、std の関数が見つかる。引数からの名前探し。XR-085）
    const stdArg = () => e.arguments.some((a) => {
      if (a.type === 'ArrayExpression' || a.type === 'LambdaExpression') return false;
      const t = decay(a.ctype === undefined ? this.expr(a) : a.ctype);
      const u = isRef(t) ? t.to : t;
      return isIter(u) || isStringType(u) || isVector(u) || isMap(u) || isPair(u) || isSmart(u);
    });
    if (!e.callee.std && !this.ast.usingStd && !e.callee.usingStd && !stdArg()) throw this.error(`${name} を使うには、std::${name} と書くか、using namespace std; を書きます`, e.callee, `'${name}' was not declared in this scope`);
    if (name === 'move') return this.moveCall(e);   // ADR-046
    if (name === 'getline') return this.getlineCall(e);   // getline(cin, s)・getline(ss, s, ',')（ADR-052）
    if (f.params[0] === 'thread') return this.threadFunc(e, name);   // ADR-048
    if (f.params[0] === 'range') return this.rangeFunc(e, name);
    if (f.params[0] === 'algo') return this.algoFunc(e, name, f.ret);
    if (f.params[0] === 'iterfn') return this.iterFunc(e, name, f.ret);
    if (f.params[0] === 'algo2') return this.algo2Func(e, name, f.ret);
    if (f.params[0] === 'same' || f.params[0] === 'lvalue-same') {
      if (e.arguments.length !== 2) throw this.error(`${name} には値を 2 つ渡します`, e, `no matching function for call to '${name}(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
      const [a, b] = e.arguments.map(x => (f.params[0] === 'same' ? this.rvalue(x) : this.expr(x)));
      if (!sameType(a, b)) throw this.error(`${name} の 2 つの値の型が違います（${typeName(a)} と ${typeName(b)}）`, e, `no matching function for call to '${name}(${gppTypeName(a)}&, ${gppTypeName(b)}&)'`);
      if (f.params[0] === 'lvalue-same' && !(e.arguments[0].lvalue && e.arguments[1].lvalue)) throw this.error('swap には変数を 2 つ渡します', e, `cannot bind non-const lvalue reference`);
      if (f.params[0] === 'lvalue-same' && e.arguments.some(x => this.readOnly(x))) {   // const の変数は入れ替えられない（ADR-025）
        const at = (x) => `${this.readOnly(x) ? 'const ' : ''}${gppTypeName(x.ctype)}&`;
        throw this.error(`${this.sourceOf(e.arguments.find(x => this.readOnly(x)))} は const なので、swap で書き換えることはできません`, e, `no matching function for call to 'swap(${e.arguments.map(at).join(', ')})'`);
      }
      if (f.params[0] === 'same' && !(isArith(a) || isStringType(a) || pairComparable(a))) throw this.error(`${name} で比べられるのは数と文字列です`, e, `no match for 'operator<'`);
      e.callee.cppFunc = name;
      e.callee.ctype = func(f.ret ?? a, []);
      return f.ret ?? a;
    }
    if (e.arguments.length !== f.params.length) throw this.error(`${name} の引数の数が合いません`, e, `no matching function for call to '${name}(${e.arguments.map(a => gppTypeName(decay(this.expr(a)))).join(', ')})'`);
    e.arguments.forEach((a, i) => {
      const p = f.params[i];
      const t = p === 'lvalue-string' ? this.expr(a) : this.rvalue(a);
      const fits = p === 'istream' ? t === T.istream : p === 'lvalue-string' ? isStringType(t) && a.lvalue
        : p === 'arith' ? isArith(t) : p === 'text' ? isStringType(t) || strLike(t) : false;
      if (!fits) throw this.error(`${name} の ${i + 1} 番目の引数の型が合いません`, a, `no matching function for call to '${name}(${e.arguments.map(x => gppTypeName(decay(x.ctype ?? this.expr(x)))).join(', ')})'`);
    });
    e.callee.cppFunc = name;
    e.callee.ctype = func(f.ret, []);
    return f.ret;
  }

  /**
   * 範囲を調べる <algorithm> の関数（ADR-038）：find(first, last, x)・count・lower_bound・upper_bound・binary_search・
   * max_element(first, last)・min_element。範囲は同じ型の vector・string のイテレーターか、同じ型のポインタ。
   * 比べるのは数・文字列・pair（sort と同じ。構造体の operator== などはまだ）
   */
  algoFunc(e, name, ret) {
    const two = name === 'max_element' || name === 'min_element';
    const args = e.arguments;
    if (two && args.length === 3) throw this.unsupportedError(`${name} に比べ方の関数を渡すこと`, e, `std::${name} with a comparison`);
    if (args.length !== (two ? 2 : 3)) {
      throw this.error(`${name} には範囲（v.begin(), v.end()）${two ? '' : 'と値'}を渡します`, e, `no matching function for call to '${name}(${args.map(a => gppArg(this.rvalue(a))).join(', ')})'`);
    }
    const tx = this.rvalue(args[0]), ty = this.rvalue(args[1]);
    if (!((isRandomIter(tx) || isPointer(tx)) && sameType(tx, ty) && (!isIter(tx) || tx.isConst === ty.isConst))) {
      throw this.error(`${name} の範囲は、同じ vector・文字列の 2 つのイテレーターか、同じ配列の 2 つのポインタで書きます`, e,
        `no matching function for call to '${name}(${args.map(a => gppArg(this.rvalue(a))).join(', ')})'`);
    }
    const elem = tx.to;
    const ok = (t) => isArith(t) || isStringType(t) || pairComparable(t);
    if (!ok(elem)) throw this.unsupportedError(`${typeName(elem)} の要素の範囲の ${name}（比べられるのは数・文字列・pair）`, e, `std::${name} over elements of type '${gppTypeName(elem)}'`);
    if (!two) {
      const vt = this.rvalue(args[2]);
      if (isArith(elem) && isArith(vt)) e.cmpType = usualArith(elem, vt);
      else if (isStringType(elem) && (isStringType(vt) || strLike(vt))) e.cmpType = null;
      else if (isPair(elem) && sameType(elem, vt)) e.cmpType = null;
      // g++ の誤りはライブラリの中（利用者の使った行）。数とポインタ（"x"）は比べる演算の誤り、ほかは operator の誤り
      else if (isArith(elem) && isPointer(decay(vt))) throw this.error(`${name} の値（${typeName(vt)}）は、要素（${typeName(elem)}）と比べられません`, args[2], 'ISO C++ forbids comparison between pointer and integer [-fpermissive]');
      else {
        // g++ の文面はライブラリの中の型の書き方（string は std::__cxx11::basic_string<char>）で、値に const が付く。upper_bound・binary_search は値が左
        const lib = (t) => gppTypeName(t).replaceAll('std::string', 'std::__cxx11::basic_string<char>');
        const el = `'${lib(elem)}'`, v = `'const ${lib(vt)}'`;
        const ops = name === 'upper_bound' || name === 'binary_search' ? `${v} and ${el}` : `${el} and ${v}`;
        throw this.error(`${name} の値（${typeName(vt)}）は、要素（${typeName(elem)}）と比べられません`, args[2], `no match for 'operator${name === 'find' || name === 'count' ? '==' : '<'}' (operand types are ${ops})`);
      }
    }
    e.callee.cppFunc = name;
    e.callee.ctype = func(ret ?? tx, []);
    e.elemType = elem;
    return ret ?? tx;
  }

  /**
   * 関数を渡すアルゴリズム（find_if・count_if・all_of・any_of・none_of・for_each・transform・remove_if）と、組で使う書き換える
   * アルゴリズム（fill・copy・remove・unique）・<numeric>（accumulate・iota・gcd・lcm）（ADR-045）。範囲は find などと同じく、
   * 同じ型の vector・string のイテレーターか、同じ型のポインタ。渡す関数は、ラムダ式・関数の名前・関数へのポインタ・関数オブジェクト
   */
  algo2Func(e, name, ret) {
    const args = e.arguments;
    const sig = (xs = args) => `${name}(${xs.map(a => gppArg(this.rvalue(a))).join(', ')})`;
    const noMatch = () => this.error(`${name} の引数が合いません`, e, `no matching function for call to '${sig()}'`);
    e.callee.cppFunc = name;
    if (name === 'gcd' || name === 'lcm') {   // <numeric>：2 つの整数（bool でない）。結果は 2 つの型をそろえた型
      if (args.length !== 2) throw noMatch();
      const [a, b] = args.map(x => this.rvalue(x));
      if (![a, b].every(t => isInteger(t))) throw this.error(`${name} に渡せるのは整数です（${typeName(a)}, ${typeName(b)}）`, e, `static assertion failed: std::${name} arguments must be integers`);
      if ([a, b].some(t => t === T.bool)) throw this.error(`${name} に bool は渡せません`, e, `static assertion failed: std::${name} arguments must not be bool`);
      const r = usualArith(a, b);
      e.callee.ctype = func(r, []);
      e.gcdType = r;
      return r;
    }
    const counts = { transform: [4], accumulate: [3, 4], unique: [2], fill: [3], copy: [3], remove: [3], iota: [3] };
    const want = counts[name] ?? [3];
    if (name === 'unique' && args.length === 3) throw this.unsupportedError('unique に等しさの関数を渡すこと', e, 'std::unique with a predicate');
    if (name === 'transform' && args.length === 5) throw this.unsupportedError('2 つの範囲の transform', e, 'std::transform with two input ranges');
    if (!want.includes(args.length)) {
      throw this.error(`${name} には範囲（v.begin(), v.end()）${{ fill: 'と値', copy: 'と書き込む先', remove: 'と値', iota: 'と最初の値', transform: 'と書き込む先と関数', accumulate: 'と最初の値（と関数）' }[name] ?? 'と関数'}を渡します`, e,
        `no matching function for call to '${sig()}'`);
    }
    const tx = this.rvalue(args[0]), ty = this.rvalue(args[1]);
    if (!((isRandomIter(tx) || isPointer(tx)) && sameType(tx, ty) && (!isIter(tx) || tx.isConst === ty.isConst))) {
      throw this.error(`${name} の範囲は、同じ vector・文字列の 2 つのイテレーターか、同じ配列の 2 つのポインタで書きます`, e, `no matching function for call to '${sig()}'`);
    }
    const elem = tx.to;
    e.elemType = elem;
    const writes = ['fill', 'remove', 'remove_if', 'unique', 'iota'].includes(name);
    if (writes) this.algoWritable(e, name, args[0], tx, elem);
    const comparable = (t) => isArith(t) || isStringType(t) || pairComparable(t);
    let r = ret ?? tx;
    switch (name) {
      case 'find_if': case 'find_if_not': case 'count_if': case 'all_of': case 'any_of': case 'none_of': case 'remove_if':
        e.callable = this.algoCallable(e, name, args[2], [elem], 'bool');
        break;
      case 'for_each':
        if (!this.discarded(e)) throw this.unsupportedError('for_each の戻り値（渡した関数オブジェクト）を使うこと', e, 'using the return value of std::for_each');
        e.callable = this.algoCallable(e, name, args[2], [elem], 'any');
        break;
      case 'transform': case 'copy': {
        const to = this.rvalue(args[2]);
        if (!(isRandomIter(to) || isPointer(to))) {
          if (args[2].type === 'CallExpression' && args[2].callee?.name === 'back_inserter') throw this.unsupportedError(`${name} の書き込む先の back_inserter`, args[2], 'std::back_inserter');
          throw this.error(`${name} の書き込む先は、vector・文字列のイテレーターか、配列のポインタで書きます`, args[2], `no matching function for call to '${sig()}'`);
        }
        this.algoWritable(e, name, args[2], to, to.to);
        e.outType = to.to;
        if (name === 'transform') {
          e.callable = this.algoCallable(e, name, args[3], [elem], to.to);
        } else if (!(sameType(elem, to.to) || (isArith(elem) && isArith(to.to)))) {
          throw this.error(`copy の書き込む先の要素（${typeName(to.to)}）に、${typeName(elem)} は入れられません`, e, `cannot convert '${gppTypeName(elem)}' to '${gppTypeName(to.to)}' in assignment`);
        }
        r = to;
        break;
      }
      case 'fill': case 'iota': {
        const vt = this.rvalue(args[2]);
        if (name === 'iota' && !(isArith(vt) && vt !== T.bool)) throw this.unsupportedError(`${typeName(vt)} の値の iota（使えるのは数と文字）`, args[2], `std::iota with a value of type '${gppTypeName(vt)}'`);
        this.convertible(args[2], elem, args[2], 'assign');
        e.valueType = vt;
        break;
      }
      case 'remove': case 'unique': {
        if (!comparable(elem)) throw this.unsupportedError(`${typeName(elem)} の要素の範囲の ${name}（== で比べられるのは数・文字列・pair）`, e, `std::${name} over elements of type '${gppTypeName(elem)}'`);
        if (name === 'remove') {
          const vt = this.rvalue(args[2]);
          if (isArith(elem) && isArith(vt)) e.cmpType = usualArith(elem, vt);
          else if (isArith(elem) && isPointer(decay(vt))) throw this.error(`remove の値（${typeName(vt)}）は、要素（${typeName(elem)}）と比べられません`, args[2], 'ISO C++ forbids comparison between pointer and integer [-fpermissive]');
          else if (!((isStringType(elem) && (isStringType(vt) || strLike(vt))) || (isPair(elem) && sameType(elem, vt)))) {
            throw this.error(`remove の値（${typeName(vt)}）は、要素（${typeName(elem)}）と比べられません`, args[2], `no match for 'operator==' (operand types are '${gppTypeName(elem)}' and '${gppTypeName(vt)}')`);
          }
        }
        break;
      }
      case 'accumulate': {
        const it = decay(this.rvalue(args[2]));
        // accumulate(…, "")：最初の値の型は const char *。string を足した結果を戻せない（g++ と同じ誤り。よくある書き間違い）
        if (isPointer(it) && isCharType(it.to) && isStringType(elem)) throw this.error('accumulate の最初の値 "" は const char * なので、string を足した結果を入れられません（string("") と書きます）', e, "cannot convert 'std::__cxx11::basic_string<char>' to 'const char*' in assignment");
        if (!(isArith(it) || isStringType(it))) throw this.unsupportedError(`${typeName(it)} の最初の値の accumulate（使えるのは数と string）`, args[2], `std::accumulate with an initial value of type '${gppTypeName(it)}'`);
        e.initType = it;
        r = it;
        if (args.length === 4) e.callable = this.algoCallable(e, name, args[3], [it, elem], it);
        else if (isArith(it) && isArith(elem)) e.sumType = usualArith(it, elem);
        else if (!(isStringType(it) && (isStringType(elem) || isCharType(elem)))) {
          throw this.error(`accumulate の最初の値（${typeName(it)}）に、要素（${typeName(elem)}）は足せません`, e, `no match for 'operator+' (operand types are '${gppTypeName(it)}' and '${gppTypeName(elem)}')`);
        }
        break;
      }
    }
    e.callee.ctype = func(r, []);
    return r;
  }

  /** 式文の式（値を使わない呼び出し）か */
  discarded(e) {
    return !!e.discarded;
  }

  /**
   * 書き換えるアルゴリズムの範囲：const でなく、要素を動かせる（コピー・代入を書いたクラスは、ライブラリの中の呼び出しを本物どおりに見せられない）。
   * const の誤りは g++ と同じく、ライブラリの中で書き込む式で知らせる（fill・copy はイテレーターをポインタに直してから書く）
   */
  algoWritable(e, name, x, t, elem) {
    if ((isIter(t) && t.isConst) || (!isIter(t) && (this.readOnly(x) || t.to?.isConst))) {
      const v = ['fill', 'iota'].includes(name) ? '__first' : name === 'unique' ? '__dest' : '__result';
      const it = gppTypeName(t);
      const at = name === 'unique' ? (isIter(t) ? `(& __dest.${it}::operator++())->${it}::operator*()` : '* ++ __dest')
        : isIter(t) && name !== 'fill' && name !== 'copy' ? `${v}.${it}::operator*()` : `* ${v}`;
      throw this.error(`${this.sourceOf(x)} は const なので、${name} で要素を書き換えることはできません`, e, `assignment of read-only location '${at}'`);
    }
    if (isStruct(elem) && (this.needsDtor(elem) || this.methodOwner(elem, 'operator=') || this.ctorsOf(elem)?.some(o => o.type.params.length === 1 && isRef(o.type.params[0]) && sameType(o.type.params[0].to, elem)))) {
      throw this.unsupportedError(`コピーのコンストラクタ・代入・デストラクタのあるクラス（${typeName(elem)}）の要素を書き換える ${name}`, e, `std::${name} of a class with a user-declared copy constructor, assignment or destructor`);
    }
  }

  /**
   * アルゴリズムに渡す関数（ADR-045）：ラムダ式・関数の名前（多重定義は引数の合うもの）・関数へのポインタ・関数オブジェクト
   * （const の operator() か、フィールドのないもの。デストラクタのないもの）。ライブラリは要素を左辺値（elem&）で渡す。
   * want：戻り値が 'bool'（真偽として使えるもの）・'any'（何でも）・型（その型に変換できるもの）。{ kind, key, owner, params, ret } を返す
   */
  algoCallable(e, name, c, argTypes, want) {
    const argOk = (p, a) => (isRef(p) ? sameType(p.to, a)
      : sameType(p, a) || (isArith(p) && isArith(a)) || (isStringType(p) && isStringType(a)));
    const retOk = (t) => (want === 'any' ? true : want === 'bool' ? isArith(t) || isPointer(t) : (sameType(t, want) || (isArith(t) && isArith(want)) || (isStringType(t) && isStringType(want))));
    const fits = (ft) => ft.params.length === argTypes.length && ft.params.every((p, i) => argOk(p, argTypes[i])) && retOk(ft.ret);
    const argList = argTypes.map(a => `${gppTypeName(a)}&`).join(', ');
    const gt = (t) => (isClosure(t) ? lambdaGpp(t.lambda) : gppTypeName(t));
    const bad = (t) => this.error(`${name} に渡す関数は、${argTypes.map(a => typeName(a).replace(/\b_Bool\b/g, 'bool')).join('・')} を受け取る関数にします`
      + `${want === 'bool' ? '（戻り値は bool）' : ''}`, c, `no match for call to '(${gt(t)}) (${argList})'`);
    if (c.type === 'Identifier' && this.lookup(c.name)?.kind === 'func') {
      const info = this.lookup(c.name);
      const ovs = info.overloads?.length ? info.overloads : [{ type: info.type, key: c.name }];
      const ov = ovs.filter(o => fits(o.type));
      if (ov.length !== 1) throw bad(ptr(ovs[0].type));
      this.expr(c);
      c.fnKey = ov[0].key ?? c.name;
      c.overloadSet = null;
      return { kind: 'function', key: c.fnKey, params: ov[0].type.params, ret: ov[0].type.ret };
    }
    if (c.type === 'Identifier' && BUILTIN_SIGS[c.name] && !this.lookup(c.name)) {
      throw this.unsupportedError(`標準ライブラリの関数 ${c.name} を ${name} に渡すこと（ラムダ式で包みます：[](char ch) { return ${c.name}(ch); }）`, c, `passing the library function '${c.name}' to std::${name}`);
    }
    const t = this.rvalue(c);
    if (isPointer(t) && isFunc(t.to)) {
      // 関数へのポインタの引数の数が違う：g++ はライブラリの中の呼び出しで too few / too many arguments と言う
      if (t.to.params.length !== argTypes.length) throw this.error(`${name} に渡す関数へのポインタの引数は ${argTypes.length} つにします`, c, `too ${t.to.params.length > argTypes.length ? 'few' : 'many'} arguments to function`);
      if (!fits(t.to)) throw bad(t);
      return { kind: 'pointer', params: t.to.params, ret: t.to.ret };
    }
    if (t?.kind === 'closure') {
      if (!fits(t.fn)) throw bad(t);
      return { kind: 'closure', params: t.fn.params, ret: t.fn.ret };
    }
    if (isStruct(t) && t.cls && this.methodOwner(t, 'operator()')) {
      const mo = this.methodOwner(t, 'operator()');
      const ovs = mo.cls.ovs.get('operator()').filter(ov => fits(ov.type));
      if (ovs.length !== 1) throw bad(t);
      const ov = ovs[0];
      if (!this.accessible(mo, ov.access)) throw this.error(`${mo.tag}::operator() は ${ov.access} なので、${name} から呼べません`, c, `'${gppTypeName(ov.type.ret)} ${mo.tag}::operator()(${ov.type.params.map(gppTypeName).join(', ')})${ov.node?.constMethod ? ' const' : ''}' is ${ov.access} within this context`);
      if (this.needsDtor(t)) throw this.unsupportedError(`デストラクタのある関数オブジェクト（${typeName(t)}）を ${name} に渡すこと`, c, `std::${name} with a function object that has a destructor`);
      return { kind: 'functor', key: ov.key ?? 'operator()', owner: mo, params: ov.type.params, ret: ov.type.ret };
    }
    throw bad(decay(t));
  }

  /** <iterator> の distance(first, last)・next(it, n)・prev(it, n)・advance(it, n)（ADR-038）。map・set のイテレーターも使える */
  iterFunc(e, name, ret) {
    const args = e.arguments;
    const t = args.length ? this.rvalue(args[0]) : null;
    const bad = () => this.error(`${name} の引数が合いません`, e, `no matching function for call to '${name}(${args.map(a => gppArg(this.rvalue(a))).join(', ')})'`);
    if (!(isIter(t) || isPointer(t))) throw bad();
    if (name === 'distance') {
      if (args.length !== 2 || !sameType(t, this.rvalue(args[1])) || (isIter(t) && t.isConst !== this.rvalue(args[1]).isConst)) throw bad();
    } else {
      if (args.length < (name === 'advance' ? 2 : 1) || args.length > 2) throw bad();
      if (args[1]) this.convertible(args[1], T.long, args[1], 'arg', { index: 2, fn: name });
      if (name === 'advance') {
        // g++：右辺値は呼べる advance がない、const のイテレーターはライブラリの中（利用者の使った行）で ++ が const を外すと言う
        if (!args[0].lvalue) throw this.error('advance には、動かすイテレーターの変数を渡します', args[0], `no matching function for call to 'advance(${gppArg(t)}, ${gppArg(decay(args[1].ctype))})'`);
        if (this.readOnly(args[0])) throw this.error(`${this.sourceOf(args[0])} は const なので、advance で動かすことはできません`, args[0], `passing 'const ${gppTypeName(t)}' as 'this' argument discards qualifiers [-fpermissive]`);
      }
    }
    e.callee.cppFunc = name;
    e.callee.ctype = func(ret ?? t, []);
    return ret ?? t;
  }

  /** C++ の標準ライブラリの名前（cout・cin・cerr・endl）。using namespace std; か std:: が要る（ADR-009） */
  stdName(e) {
    const STREAMS = { cout: T.ostream, cerr: T.ostream, cin: T.istream, endl: T.manip };
    // unique_lock<mutex> lk(m, defer_lock);（ADR-048 段階 2）。try_to_lock・adopt_lock はまだ
    if ((e.name === 'defer_lock' || e.name === 'try_to_lock' || e.name === 'adopt_lock') && (e.std || this.ast.usingStd || e.usingStd) && ['mutex', 'condition_variable', 'future'].some(h => this.ast.includes.includes(h))) {
      if (e.name !== 'defer_lock') throw this.unsupportedError(`std::${e.name}`, e, `std::${e.name}`);
      e.deferLock = true;
      return T.deferLock;
    }
    // fixed・left・hex・boolalpha など（引数のない書式の操作子。<iostream> にある。ADR-052）
    if (MANIP_NAMES.has(e.name) && (e.std || this.ast.usingStd || e.usingStd) && ['iostream', 'iomanip', 'sstream'].some(h => this.ast.includes.includes(h))) {
      e.manip = e.name;
      return T.manip;
    }
    if (!(e.name in STREAMS)) {
      // 本物にある関数（std::find_if など）は、呼び出しの所で「まだ対応していません」と言う（「std にない」と言わない）
      const real = UNSUPPORTED_LIBRARY.has(e.name) || (e.called && (STD_C.has(e.name) || STD_CPP.has(e.name)));
      if (e.std && !real) {
        const lib = this.libraryName(e);
        if (lib?.error) throw lib.error;
        throw this.error(lib ? `std::${e.name} を使うには #include <${lib.header}> が必要です` : `std::${e.name} は標準ライブラリにありません（つづりを確かめてください）`, e, `'${e.name}' is not a member of 'std'`);
      }
      return null;
    }
    if (!e.std && !this.ast.usingStd && !e.usingStd) {
      throw this.error(`${e.name} を使うには、std::${e.name} と書くか、using namespace std; を書きます`, e, `'${e.name}' was not declared in this scope`);
    }
    if (!this.ast.includes.includes('iostream')) {
      throw this.error(`${e.name} を使うには #include <iostream> が必要です`, e, e.std ? `'${e.name}' is not a member of 'std'` : `'${e.name}' was not declared in this scope`);
    }
    e.stream = e.name;
    return STREAMS[e.name];
  }

  /** ストリームの << と >>（cout << x・cin >> x）。式の値はストリーム（ADR-009） */
  streamOp(e, s) {
    // 文字列のストリーム（ADR-052）：式の型は本物と同じ ostream &・istream &（続けて << >> を書ける。.str() は書けない）
    const result = (dir) => (s.sstream ? (dir === 'out' ? T.ostream : T.istream) : s);
    if (streamWrites(s) && e.operator === '<<') {
      const b = this.rvalue(e.right);
      if (isStruct(b) && b.cls) {   // cout << v（ostream& operator<<(ostream&, const V&)。Phase 7c）
        const oc = this.operatorCall(e, '<<', [e.left, e.right]);
        e.stream = 'out';
        return isStream(oc) ? oc : result('out');
      }
      // cout << v（v は vector・pair など）：自分で書いた ostream &operator<<(ostream &, const vector<int> &) があれば、それを呼ぶ（台帳 XR-070）
      const printable = isArith(b) || isPointer(b) || b === T.manip || isStringType(b);
      const free = this.globals.get('operator<<');
      if (!printable && (free?.kind === 'func' && (free.overloads ?? []).some(ov => ov.type.params.length === 2) || free?.kind === 'template' && free.tpl.params.length === 2)) {
        const oc = this.operatorCall(e, '<<', [e.left, e.right], true);
        e.stream = 'out';
        return isStream(oc) ? oc : result('out');
      }
      if (!printable) {
        throw this.error(`${typeName(b)} の値は cout に書けません`, e, `no match for 'operator<<' (operand types are 'std::ostream' {aka 'std::basic_ostream<char>'} and '${gppTypeName(b)}')`);
      }
      e.stream = 'out';
      return result('out');
    }
    if (streamReads(s) && e.operator === '>>') {
      const b = this.expr(e.right);
      // cin >> hex・cin >> ws・cin >> setw(8)（入力の操作子）はまだ（ADR-052 ★1）
      if (b === T.manip) throw this.unsupportedError('入力のストリームに書く操作子（cin >> hex・ws・setw など）', e.right, 'manipulators on input streams');
      const charArray = isArray(b) && isCharType(b.of);
      if (e.right.lvalue && this.ast.lang === 'cpp' && this.readOnly(e.right)) {   // cin >> の先が const（ADR-025）
        throw this.error(`${this.readOnly(e.right).ja}なので、cin >> で読み込むことはできません`, e,
          `no match for 'operator>>' (operand types are 'std::istream' {aka 'std::basic_istream<char>'} and ${this.constQuoted(e.right)})`);
      }
      if (!e.right.lvalue || !(isArith(b) || charArray || isStringType(b))) {
        throw this.error('cin >> のあとには、値を入れる変数を書きます', e, `no match for 'operator>>' (operand types are 'std::istream' {aka 'std::basic_istream<char>'} and '${gppTypeName(b)}')`);
      }
      e.stream = 'in';
      return result('in');
    }
    if (s.sstream) {   // istringstream に <<、ostringstream に >>（ADR-052）
      const b = decay(this.rvalue(e.right));
      throw this.error(`${typeName(s)} は${s.dir === 'in' ? '読むだけのストリームなので、<< で書くことはできません' : '書くだけのストリームなので、>> で読むことはできません'}（読み書きの両方なら stringstream を使います）`, e,
        `no match for 'operator${e.operator}' (operand types are ${gppStreamQuoted(s)} and '${gppTypeName(b)}')`);
    }
    throw this.error(`${s.dir === 'out' ? 'cout には <<' : 'cin には >>'} を使います`, e,
      `no match for 'operator${e.operator}' (operand types are '${s.name}' and '${typeName(this.rvalue(e.right))}')`);
  }

  /**
   * 文字列のストリームの宣言（ADR-052）：stringstream ss;・istringstream in(s);・stringstream ss("1 2");・ss{s}。
   * d.streamInit に中身の式（なければ null）を置く。写し（stringstream b = a;・b(a)）は g++ と同じ誤り
   */
  sstreamDecl(d) {
    const t = d.ctype;
    const args = d.ctorArgs ?? (d.init ? [d.init] : []);
    const first = args[0] ? decay(this.rvalue(args[0])) : null;
    if (args.length === 1 && isStream(first)) {
      throw this.error(`${typeName(t)} は写せません（${this.sourceOf(args[0])} をもう 1 つ作ることはできません）`, d, sstreamDeleted(t));
    }
    if (d.init) throw this.unsupportedError(`${typeName(t)} を = で初期化すること（${typeName(t)} ${d.id.name}(文字列); と書きます）`, d, `copy-initialization of '${gppTypeName(t)}'`);
    if (args.length > 1) throw this.unsupportedError(`${typeName(t)} の開き方の指定（ios::app など）`, d, 'open modes of string streams');
    if (first && !(isStringType(first) || strLike(first))) {
      throw this.error(`${typeName(t)} は、文字列から作ります（${typeName(first)} の値が書かれています）`, args[0],
        isArith(first) ? `invalid conversion from '${gppTypeName(first)}' to 'std::ios_base::openmode' [-fpermissive]` : `no matching function for call to 'std::__cxx11::basic_${t.name}<char>::basic_${t.name}(${gppTypeName(first)}&)'`);
    }
    d.streamInit = args[0] ?? null;
    d.ctorArgs = null;
    d.brace = false;
  }

  /** setw(n)・setprecision(n)・setfill(c)（<iomanip>。ADR-052）。値は書式の操作子 */
  manipCall(e) {
    const name = e.callee.name;
    if (!e.callee.std && !this.ast.usingStd && !e.callee.usingStd) throw this.error(`${name} を使うには、std::${name} と書くか、using namespace std; を書きます`, e.callee, `'${name}' was not declared in this scope`);
    const sig = `std::${MANIP_FUNCS[name]}${name === 'setfill' ? '<_CharT> std::setfill(_CharT)' : ` std::${name}(int)`}`;
    if (e.arguments.length !== 1) {
      throw this.error(`${name} には値を 1 つ渡します`, e, name === 'setfill' ? `no matching function for call to 'setfill(${e.arguments.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')})'`
        : `too ${e.arguments.length ? 'many' : 'few'} arguments to function '${sig}'`);
    }
    const a = e.arguments[0];
    const t = decay(this.rvalue(a));
    if (name === 'setfill') {
      // setfill('*')：埋める文字は char（数を書くと、g++ は cout に書けない _Setfill<int> を作る）
      if (!isCharType(t)) throw this.error(`setfill には文字（'*' など）を渡します（${typeName(t)} の値が書かれています）`, a, `no match for 'operator<<' (operand types are 'std::ostream' {aka 'std::basic_ostream<char>'} and 'std::_Setfill<${gppTypeName(t)}>')`);
    } else this.convertible(a, T.int, a, 'arg', { index: 1, fn: sig });
    e.manipCall = name;
    e.callee.manipFunc = name;
    e.callee.ctype = func(T.manip, []);
    return (e.ctype = T.manip);
  }

  /** getline(cin, s)・getline(ss, s)・getline(ss, s, ',')（3 つ目は区切りの文字。ADR-052） */
  getlineCall(e) {
    const args = e.arguments;
    const types = args.map((a, i) => (i === 1 ? this.expr(a) : decay(this.rvalue(a))));
    const sig = () => `no matching function for call to 'getline(${args.map((a, i) => (isStream(types[i]) ? `${gppStreamNames(types[i])[0]}&` : gppTypeName(decay(types[i])) + (a.lvalue ? '&' : ''))).join(', ')})'`;
    if (args.length !== 2 && args.length !== 3) throw this.error('getline には、ストリームと文字列の変数（と区切りの文字）を渡します', e, sig());
    if (!streamReads(types[0])) throw this.error('getline の 1 つ目には、読むストリーム（cin・istringstream・stringstream）を渡します', args[0], sig());
    if (!isStringType(types[1]) || !args[1].lvalue) throw this.error('getline の 2 つ目には、string の変数を渡します', args[1], sig());
    if (this.readOnly(args[1])) {   // getline(cin, s) の s が const（ADR-025）
      throw this.error(`${this.sourceOf(args[1])} は const の文字列なので、getline で読み込むことはできません`, e, `no matching function for call to 'getline(${gppStreamNames(types[0])[0]}&, const std::string&)'`);
    }
    if (args.length === 3 && !isCharType(types[2])) throw this.error("getline の 3 つ目には、区切りの文字（',' など）を渡します", args[2], sig());
    e.callee.cppFunc = 'getline';
    e.callee.ctype = func(T.istream, []);
    return T.istream;
  }

  /** ストリームのメソッド（ADR-052）：ss.str()・ss.str(s)・eof()・fail()・good()・clear()・precision・width・fill */
  streamMethod(e, t) {
    const name = e.callee.property.name;
    const m = STREAM_METHODS[name];
    const cls = t.sstream ? `std::__cxx11::basic_${t.name}<char>` : t === T.ostream ? 'std::basic_ostream<char>' : 'std::basic_istream<char>';
    const usable = m && (m[1] !== 'sstream' || t.sstream);
    if (!usable) {
      if (STREAM_METHODS_LATER.has(name)) throw this.existsButLater(`ストリームの ${name}`, e, `the stream member function '${name}'`);
      throw this.error(`${typeName(t)} に ${name} はありません${name === 'str' ? '（str() は stringstream・ostringstream・istringstream で使えます）' : ''}`, e,
        `'${gppStreamNames(t)[0]}' {aka 'class ${gppStreamNames(t)[1]}'} has no member named '${name}'`);
    }
    const args = e.arguments;
    const types = args.map(a => decay(this.rvalue(a)));
    const noMatch = () => this.error(`${name} の引数が合いません`, e, `no matching function for call to '${cls}::${name}(${types.map(gppTypeName).join(', ')})'`);
    if (!m[0].includes(args.length)) throw noMatch();
    e.streamMethod = name;
    e.callee.ctype = func(T.void, []);
    switch (name) {
      case 'str':
        if (args.length && !(isStringType(types[0]) || strLike(types[0]))) throw noMatch();
        return args.length ? T.void : T.string;
      case 'eof': case 'fail': case 'good': return T.bool;
      case 'clear': return T.void;
      case 'fill':
        if (args.length && !isArith(types[0])) throw noMatch();
        return T.char;
      default:   // precision・width
        if (args.length && !isArith(types[0])) throw noMatch();
        return T.long;
    }
  }

  /**
   * va_start(ap, n)・va_arg(ap, int)・va_end(ap)・va_copy(dst, src)（<stdarg.h> のマクロ。ADR-031）。
   * 引数の数の誤りは gcc の前処理と同じ文面。va_list でない引数は、gcc が __builtin_va_start などへの渡し方として知らせる文面
   */
  vaCall(e) {
    const name = e.callee.name;
    const want = VA_MACROS[name];
    e.vaOp = name;
    const n = e.arguments.length;
    if (name !== 'va_arg' && n !== want) {
      throw this.error(`${name} の引数は ${want} 個です`, e, n < want ? `macro "${name}" requires ${want} arguments, but only ${Math.max(n, 1)} given` : `macro "${name}" passed ${n} arguments, but takes just ${want}`);
    }
    const lists = name === 'va_start' || name === 'va_arg' ? e.arguments.slice(0, 1) : e.arguments;
    lists.forEach((a, i) => {
      a.vaArg = true;
      const t = this.expr(a);
      if (t === T.valist) return;
      if (name === 'va_arg') throw this.error('va_arg の 1 つ目には、va_list の変数を書きます', e, "first argument to 'va_arg' not of type 'va_list'");
      // g++ は va_list を __va_list_tag * の引数として渡す形で知らせる（ADR-032）
      const en = this.ast.lang === 'cpp' ? (isInteger(t) ? `invalid conversion from '${gppTypeName(t)}' to '__va_list_tag*' [-fpermissive]` : `cannot convert '${gppTypeName(decay(t))}' to '__va_list_tag*'`)
        : isInteger(t) ? `passing argument ${i + 1} of '__builtin_${name}' makes pointer from integer without a cast`
        : isPointer(decay(t)) ? `passing argument ${i + 1} of '__builtin_${name}' from incompatible pointer type`
          : `incompatible type for argument ${i + 1} of '__builtin_${name}'`;
      throw this.error(`${name} の ${i + 1} つ目には、va_list の変数を書きます（${typeName(t)} の値が書かれています）`, a, en);
    });
    if (name === 'va_start') {
      if (!this.fn?.variadic) throw this.error('va_start は、引数に ... のある関数の中で使います', e, "'va_start' used in function with fixed arguments");
      const last = e.arguments[1];
      this.expr(last);
      const lastName = this.fn.params.at(-1).name;
      if (last.type !== 'Identifier' || last.name !== lastName) {
        throw this.error(`va_start の 2 つ目には、... の直前の引数の名前（${lastName}）を書きます`, e, "second parameter of 'va_start' not last named argument");
      }
    }
    if (name !== 'va_arg') return T.void;
    const t = e.vaType;
    if (VA_PROMOTED.has(t.kind)) {
      const to = t === T.float ? T.double : T.int;
      const err = this.error(`${typeName(t)} の値は、... に渡すときに ${typeName(to)} になります。va_arg には ${typeName(to)} を書きます`, { loc: e.vaTypeLoc },
        `'${gccTypeName(t)}' is promoted to '${gccTypeName(to)}' when passed through '...'`);
      throw err;
    }
    if (!isScalar(t)) throw this.unsupportedError(`va_arg で ${typeName(t)} を読むこと`, e, `va_arg with the type '${typeName(t)}'`);
    return t;
  }

  /**
   * C の <stdatomic.h> の atomic_load(&n)・atomic_fetch_add(&n, 1) など（ADR-048 段階 3 ★13）。gcc の総称の関数と同じく、
   * atomic_int のほか、ふつうの整数を指すポインタも受け付ける（どちらも、ひとまとまりの読み書きとして扱う）
   */
  cAtomicCall(e) {
    const name = e.callee.name;
    const n = C_ATOMIC_FUNCS[name];
    const args = e.arguments;
    if (args.length !== n) throw this.error(`${name} の引数の数が違います（${n} つ渡します）`, e, `macro "${name}" ${args.length > n ? 'passed' : 'requires'} ${n} arguments, but ${args.length > n ? 'takes just' : 'only'} ${args.length > n ? n : args.length}${args.length > n ? '' : ' given'}`);
    const pt = decay(this.expr(args[0]));
    // gcc の総称の関数は、1 つ目の引数の指す先を読み書きする。足し引き（fetch_*）は整数だけ（bool も不可）、読み書きはどの型でもよい
    if (!isPointer(pt)) throw this.error(`${name} の 1 つ目の引数には、atomic の変数のアドレス &n を渡します`, args[0], `invalid type argument of unary '*' (have '${gccTypeName(pt)}')`);
    const of = isAtomic(pt.to) ? pt.to.of : pt.to;
    const fetch = name.startsWith('atomic_fetch_');
    if (fetch && !isPointer(of) && !(isInteger(of) && of !== T.bool)) {
      throw this.error(`${name} の 1 つ目の引数には、整数の atomic の変数のアドレス &n を渡します`, args[0], `operand type '${gccTypeName(pt)}' is incompatible with argument 1 of '__${name}'`);
    }
    if (!(isInteger(of) || of === T.bool)) throw this.unsupportedError(`整数でない値の ${name}`, args[0], `${name} on a value that is not an integer`);
    if (n === 2) this.convertible(args[1], of, args[1], 'arg');
    e.cAtomic = name;
    e.callee.builtin = null;
    return (e.ctype = ['atomic_store', 'atomic_init'].includes(name) ? T.void : of);
  }

  /**
   * assert(条件)（<assert.h>・<cassert> のマクロ。ADR-051）。条件は if と同じく数かポインタ（C++ はクラスの operator bool も）。値は void。
   * NDEBUG を定義してから読み込んでいれば、何もしない（条件は調べないし、評価もしない。本物の前処理と同じ）
   */
  assertCall(e) {
    const cpp = this.ast.lang === 'cpp';
    if (!this.ast.includes.includes('assert.h')) {
      throw this.error(`assert を使うには #include ${cpp ? '<cassert>' : '<assert.h>'} が必要です`, e, cpp ? "'assert' was not declared in this scope" : "implicit declaration of function 'assert'");
    }
    const n = e.arguments.length;
    if (n > 1) throw this.error('assert の引数は 1 つです（assert(条件)）', e, `macro "assert" passed ${n} arguments, but takes just 1`);
    if (n === 0) throw this.error('assert の ( ) の中に条件を書きます（assert(条件)）', e, `expected ${this.ast.lang === 'cpp' ? 'primary-expression' : 'expression'} before ')' token`);
    e.callee.builtin = null;
    if (this.ast.assertOff) {
      e.assertOp = { off: true };
      return (e.ctype = T.void);
    }
    try { this.cond(e.arguments[0]); } catch (err) {
      // C++ の assert は条件を bool に変換する。変換できない型（string など）は、g++ と同じ文面で知らせる
      if (!cpp || err.gcc !== 'used struct type value where scalar is required') throw err;
      throw this.error(`assert の条件には、数・ポインタ・bool の式を書きます（${typeName(decay(e.arguments[0].ctype))} は条件にできません）`, e.arguments[0],
        `invalid 'static_cast' from type ${gppQuoted(decay(e.arguments[0].ctype))} to type 'bool'`);
    }
    // 止まったときに見せる条件の文字（本物は書いたとおりの式を、空白を 1 つに詰めて出す）
    const text = this.sourceOf(e.arguments[0]).split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/).map((part, i) => (i % 2 ? part : part.replace(/\s+/g, ' '))).join('').trim();
    e.assertOp = { text };
    return (e.ctype = T.void);
  }

  builtinType(e) {
    e.builtin = e.name;
    const s = BUILTIN_SIGS[e.name];
    const header = s.header;
    if (header && !this.ast.includes.includes(header)) {
      throw this.error(`${e.name} を使うには #include <${header}> が必要です`, e, `implicit declaration of function '${e.name}'`);
    }
    // usleep は、-std=c17 では最初の #include より前に #define _DEFAULT_SOURCE を書いたときだけ宣言される（gcc と同じ。ADR-048 段階 3 ★12）
    if (e.name === 'usleep' && !this.ast.posixFeatures) {
      throw this.error('usleep を使うには、最初の #include より前に #define _DEFAULT_SOURCE を書きます（-std=c17 の gcc と同じです。秒で待つなら sleep が使えます）', e, "implicit declaration of function 'usleep'; did you mean 'sleep'?");
    }
    return func(s.ret, s.params, !!s.variadic);
  }

  call(e) {
    if (this.ast.lang === 'c' && e.callee.type === 'Identifier' && C_ATOMIC_FUNCS[e.callee.name] !== undefined && !this.lookup(e.callee.name) && this.ast.includes.includes('stdatomic.h')) return this.cAtomicCall(e);
    if (e.callee.type === 'MemberExpression' && !e.callee.computed && e.callee.arrow && this.ast.lang === 'cpp') {
      // p->size()（string・vector・map を指すポインタ・スマートポインタ。ADR-046）：(*p).size() と読む
      const pt = decay(this.expr(e.callee.object));
      const to = isPointer(pt) ? pt.to : isOwningSmart(pt) ? pt.of : null;
      if (to && (isStringType(to) || isVector(to) || isMap(to))) {
        const o = e.callee.object;
        e.callee.object = { type: 'UnaryExpression', operator: '*', argument: o, loc: o.loc, end: o.end, range: o.range };
        e.callee.arrow = false;
      }
    }
    if (e.callee.type === 'MemberExpression' && !e.callee.computed) {
      const ot = this.expr(e.callee.object);
      if (!e.callee.arrow && isStream(ot)) return this.streamMethod(e, ot);   // ss.str()・cout.precision(2)（ADR-052）
      if (!e.callee.arrow && isStringType(ot)) return this.stringMethod(e);
      if (!e.callee.arrow && isAdapter(ot)) return this.adapterMethod(e, ot);   // queue・stack・priority_queue・set（ADR-034）
      if (!e.callee.arrow && isVector(ot)) return this.vectorMethod(e, ot);
      if (!e.callee.arrow && isMap(ot)) return this.mapMethod(e, ot);
      if (!e.callee.arrow && isSmart(ot)) return this.smartMethod(e, ot);   // p.get()・p.reset()（ADR-046）
      if (!e.callee.arrow && (isSyncType(ot) || isDuration(ot))) return this.syncMethod(e, ot);   // t.join()・m.lock()・c.load()（ADR-048）
      if (!e.callee.arrow && isExc(ot)) {   // e.what()
        if (e.callee.property.name !== 'what' || e.arguments.length) throw this.error(`例外の ${e.callee.property.name} はまだ対応していません（e.what() でメッセージを取り出します）`, e, `'${ot.name}' has no member named '${e.callee.property.name}'`);
        e.excWhat = true;
        return ptr(T.char);
      }
      const st = e.callee.arrow ? (isPointer(decay(ot)) ? decay(ot).to : isOwningSmart(decay(ot)) ? decay(ot).of : null) : ot;   // p->f()（スマートポインタも。ADR-046）
      const mo = st && this.methodOwner(st, e.callee.property.name);
      if (mo) return this.methodCall(e, mo, e.callee.object, e.callee.arrow, e.callee.property.name);
    }
    if (e.callee.type === 'Identifier' && e.callee.qualifier) {
      // Animal::describe()：基底クラス（か自分）のメンバー関数を、クラスの名前を付けて呼ぶ（仮想関数でも選ばない。Phase 7）
      const q = e.callee.qualifier, here = this.fn?.owner;
      const mo = this.methodOwner(q, e.callee.name);
      if (!mo) throw this.error(`${q.tag} にメンバー関数 ${e.callee.name} はありません`, e, `'${e.callee.name}' is not a member of '${q.tag}'`);
      // Counter::total()（static のメンバー関数はオブジェクトなしで、どこからでも呼べる。ADR-023）
      if (mo.cls.ovs.get(e.callee.name).every(ov => ov.isStatic)) return this.methodCall(e, mo, null, false, e.callee.name);
      if (!here || !(here === q || isBaseOf(q, here))) {
        throw this.error(`${q.tag}::${e.callee.name}() は、${q.tag} かその派生クラスのメンバー関数の中で呼びます`, e, `cannot call member function without object`);
      }
      return this.methodCall(e, mo, null, false, e.callee.name);
    }
    if (e.callee.type === 'Identifier' && this.ast.lang === 'cpp') {
      const info = this.lookup(e.callee.name);
      if (info?.kind === 'template') return this.templateCall(e, info.tpl);
      if (info?.kind === 'method') return this.methodCall(e, info.owner, null, false, info.name);
    }
    if (e.callee.type === 'Identifier' && this.ast.lang === 'cpp' && MANIP_FUNCS[e.callee.name] && !this.lookup(e.callee.name)) {   // setw(8)（ADR-052）
      if (this.ast.includes.includes('iomanip')) return this.manipCall(e);
      if (this.ast.includes.includes('iostream')) {
        const name = e.callee.name;
        throw this.error(`${name} を使うには #include <iomanip> が必要です`, e.callee, e.callee.std ? `'${name}' is not a member of 'std'` : `'${name}' was not declared in this scope`);
      }
    }
    if (e.callee.type === 'Identifier' && this.ast.lang === 'cpp' && CPP_FUNCS[e.callee.name] && !this.lookup(e.callee.name)) return this.cppFunc(e);
    if (e.callee.type === 'Identifier' && e.callee.name === 'assert' && !this.lookup('assert')) return this.assertCall(e);   // ADR-051
    if (e.vaType || (e.callee.type === 'Identifier' && Object.hasOwn(VA_MACROS, e.callee.name)
      && this.ast.includes.includes('stdarg.h') && !this.lookup(e.callee.name))) return this.vaCall(e);
    if (e.callee.type === 'Identifier') e.callee.called = true;   // 呼ぶ名前（標準ライブラリの名前なら「まだ対応していません」。ADR-030）
    let ft = this.expr(e.callee);
    // 関数オブジェクト（クラスのオブジェクトを呼ぶ。add5(3)・Add(10)(1)・cmp(a, b)）：operator() の呼び出し（ADR-014）
    const objType = isRef(ft) ? ft.to : ft;
    if (this.ast.lang === 'cpp' && isStruct(objType) && objType.cls) return this.operatorCall(e, '()', [e.callee, ...e.arguments]);
    const finfo = e.callee.funcName ? this.lookup(e.callee.name) : null;
    // 関数へのポインタを通した呼び出し（f(1, 2)・(*f)(1, 2)・ops[i](1, 2)・c.op(1, 2)。Phase 6a）：呼ぶ関数は実行するときに決まる
    if (isClosure(ft)) { ft = ft.fn; e.closureCall = true; }   // ラムダ式の値を呼ぶ（f(1, 2)。Phase 6b）
    else if (!e.callee.funcName && !e.callee.builtin) {
      const t = isPointer(ft) && isFunc(ft.to) ? ft.to : ft;
      if (!isFunc(t)) {
        const what = e.callee.type === 'Identifier' ? e.callee.name : null;
        throw this.error(what ? `${what} は関数ではありません` : '呼び出せるのは関数と関数へのポインタです', e,
          what ? `called object '${what}' is not a function or function pointer` : 'called object is not a function or function pointer');
      }
      ft = t;
      e.indirect = true;
    }
    // 同じ名前の関数が 2 つ以上のときだけ選ぶ（1 つなら、g++ と同じく、その関数への渡し方の誤りとして知らせる）
    if (finfo?.overloads?.length > 1) {
      const ov = this.resolveOverload(e, finfo);
      ft = e.callee.ctype = ov.type;
      e.callee.fnKey = ov.key;
    }
    if (!isFunc(ft)) throw this.error(`${e.callee.name} は関数ではありません`, e, `called object '${e.callee.name}' is not a function or function pointer`);
    if (finfo?.overloads?.length === 1 && autoRet(finfo.overloads[0].type.ret)) {   // auto の戻り値（ADR-039）：まだなら本体から決める
      ft = e.callee.ctype = finfo.type = this.deduced(finfo.overloads[0], e).type;
    }
    if (finfo?.overloads) {
      // C++ の関数：既定値のある引数は省ける
      const ov = finfo.overloads.length > 1 ? finfo.overloads.find(o => o.key === e.callee.fnKey) : finfo.overloads[0];
      if (ov.params?.some(p => p.defaultArg)) {
        this.callAt = e;
        e.defaultArgs = this.checkArgs(e.arguments, ft, ov.params, e.callee.name);
        this.callAt = null;
        if ((isStruct(ft.ret) && this.needsDtor(ft.ret)) || ownsDtor(ft.ret)) e.tempDtor = true;
        return this.callResult(e, ft.ret);
      }
    }
    if ((isStruct(ft.ret) && this.needsDtor(ft.ret)) || ownsDtor(ft.ret)) e.tempDtor = true;
    const n = e.arguments.length, np = ft.params.length;
    // 呼んだ式の書き方：関数の名前、関数へのポインタなら式（gcc は (*f) を f と書く。g++ は書かない）
    const calleeText = e.indirect ? this.sourceOf(e.callee.type === 'UnaryExpression' && e.callee.operator === '*' ? e.callee.argument : e.callee) : e.callee.name;
    if ((n < np || n > np) && e.closureCall) {
      // ラムダ式の値の呼び出し：g++ は呼び出しの型の合うものがない、と書く
      const L = e.callee.ctype.lambda;
      const sig = `${L.ownerName ? `${L.ownerName}()::` : ''}<lambda(${ft.params.map(gppTypeName).join(', ')})>`;
      throw this.error(`ラムダ式 ${calleeText} の引数の数が合いません（${np} 個のところに ${n} 個）`, e,
        `no match for call to '(${sig}) (${e.arguments.map(a => gppTypeName(decay(this.rvalue(a)))).join(', ')})'`);
    }
    if (n < np || (n > np && !ft.variadic)) {
      const few = n < np ? 'few' : 'many';
      const en = this.ast.lang === 'cpp'
        ? (e.indirect ? `too ${few} arguments to function` : `too ${few} arguments to function '${gppTypeName(ft.ret)} ${e.callee.name}(${ft.params.map(gppTypeName).join(', ')})'`)
        : `too ${few} arguments to function '${calleeText}'`;
      throw this.error(`関数 ${calleeText} の引数の数が合いません（${np} 個のところに ${n} 個）`, e, en);
    }
    e.arguments.forEach((a, i) => {
      if (i < np && !e.callee.builtin) this.braceExpr(a, ft.params[i]);   // f({1, 2})（ADR-033）
      // 参照の引数：呼び出し元の場所に結び付ける（配列を先頭のポインタにしない）
      if (i < np && isRef(ft.params[i])) { this.expr(a); a.refBind = this.bindRef(a, ft.params[i], a); return; }
      this.rvalue(a);
      if (isArray(a.ctype) && !a.isString) a.showDecayed = true;   // 可変長の引数（printf の %s）も、渡るのは先頭のポインタ
      // 自分で書いた可変長引数の関数の ... に、構造体を渡す（va_arg(ap, struct P)）のはまだ（ADR-031）
      if (i >= np && !e.callee.builtin && isStruct(a.ctype)) throw this.unsupportedError('構造体を可変長引数（...）として渡すこと', a, 'passing a struct as a variadic argument');
      // nullptr を ... に渡すと void * になる（C++ の [expr.call]。並びの終わりの印。ADR-032）
      if (i >= np && !e.callee.builtin && a.isNullptr) a.vaPassType = ptr(T.void);
      // C++：string・vector・map・ラムダ式の値などを ... に渡すのもまだ（g++ は通すが、va_arg で読める型が決まらない。ADR-032）
      if (i >= np && !e.callee.builtin && !isScalar(decay(isRef(a.ctype) ? a.ctype.to : a.ctype))) {
        throw this.unsupportedError(`${typeName(a.ctype)} の値を可変長引数（...）として渡すこと`, a, `passing a '${typeName(a.ctype)}' as a variadic argument`);
      }
      if (i < np) this.convertible(a, ft.params[i], a, 'arg', { index: i + 1, fn: calleeText }, this.paramConst(e, i));
      if (i < np && (isStruct(ft.params[i]) || ownsDtor(ft.params[i])) && ['ConstructExpression', 'CallExpression'].includes(a.type)) a.prvalueConsumed = true;
      if (i < np) this.markCopy(a, ft.params[i]);
    });
    if (e.callee.builtin === 'scanf') e.scanfTypes = e.arguments.slice(1).map(a => decay(a.ctype));
    const ff = FORMAT_FUNCS[e.callee.builtin];
    if (ff && e.arguments[ff.fmt]?.isString) this.formatArgs(e, ff);
    return this.callResult(e, ft.ret);
  }
}

/**
 * 型引数の推論（ADR-018）：引数の形 P（型パラメータを含む）と引数の型 A を照らし合わせ、型パラメータ → 型を b に足す。
 * 合わなければ { conflict, a, b }（同じ型パラメータに違う型）か { mismatch: true }、合えば null
 */
function deduce(P, A, b, fixed = new Set()) {
  if (P.kind === 'tparam') {
    if (fixed.has(P.name)) return null;
    const have = b.get(P.name);
    if (have && !sameType(have, A)) return { conflict: P.name, a: have, b: A };
    if (!have) b.set(P.name, A);
    return null;
  }
  if (!hasTparam(P)) return null;   // 型パラメータを含まない引数は、実体の検査で変換を確かめる
  if (P.kind === 'ptr' && isPointer(A)) return deduce(P.to, A.to, b, fixed);
  if (P.kind === 'array' && isArray(A)) return deduce(P.of, A.of, b, fixed);
  if (P.kind === 'vector' && isVector(A) && (P.adapter ?? null) === (A.adapter ?? null) && (P.cmp ?? null) === (A.cmp ?? null)) return deduce(P.of, A.of, b, fixed);
  if (P.kind === 'map' && isMap(A)) return deduce(P.key, A.key, b, fixed) ?? deduce(P.val, A.val, b, fixed);
  if (P.kind === 'tinst' && isStruct(A) && A.template?.name === P.template && A.template.args.length === P.args.length) {
    for (const [i, p] of P.args.entries()) { const r = deduce(p, A.template.args[i], b, fixed); if (r) return r; }
    return null;
  }
  return { mismatch: true };
}

/** 仮想関数の形（表の鍵）：名前と引数の型 */
const vsig = (name, ft) => `${name}(${ft.params.map(p => typeName(p)).join(', ')})`;

/** 同じ式か（v.begin(), v.end() の v。名前の変数だけ） */
const sameNode = (a, b) => a.type === 'Identifier' && b.type === 'Identifier' && a.name === b.name;

/** char *（文字列リテラルを含む） */
const strLike = (t) => isPointer(t) && isCharType(t.to);

/**
 * std::string のメソッド（ADR-009 の追記 5a）。params：引数の型（'text' は string・char *・char）。min：省略できない引数の数。
 * lvalue：結果が文字の場所（s.at(0) = 'x' と書ける）
 */
const STRING_METHODS = {
  size: { params: [], min: 0, ret: T.ulong },
  length: { params: [], min: 0, ret: T.ulong },
  empty: { params: [], min: 0, ret: T.bool },
  substr: { params: [T.ulong, T.ulong], min: 0, ret: T.string },
  find: { params: ['text', T.ulong], min: 1, ret: T.ulong },
  at: { params: [T.ulong], min: 1, ret: T.char, lvalue: true },
  front: { params: [], min: 0, ret: T.char, lvalue: true },
  back: { params: [], min: 0, ret: T.char, lvalue: true },
  push_back: { params: [T.char], min: 1, ret: T.void, mutates: 'passing' },
  pop_back: { params: [], min: 0, ret: T.void, mutates: 'passing' },
  append: { params: ['text'], min: 1, ret: T.void, mutates: 'overloaded' },
  clear: { params: [], min: 0, ret: T.void, mutates: 'passing' },
  c_str: { params: [], min: 0, ret: ptr(T.char) },
};

/** 標準ライブラリの関数の、const を指す引数（0 から数える。printf(const char *format, …)・strcpy(char *, const char *) など。ADR-027） */
const CONST_PARAMS = {
  printf: [0], scanf: [0], puts: [0], sprintf: [1], snprintf: [2], bsearch: [0, 1], atoi: [0], atof: [0],
  strlen: [0], strcpy: [1], strncpy: [1], strcat: [1], strcmp: [0, 1], strncmp: [0, 1], strchr: [0], strrchr: [0], strstr: [0, 1],
  memcpy: [1], memmove: [1],
};

/** C++ の標準ライブラリの関数（std:: の名前。ADR-009 の追記 5a） */
/** スコープの終わりなどに、指す先を手放す必要のある型（unique_ptr・shared_ptr と、その配列・vector。ADR-046） */
export function ownsSmart(t) {
  return isOwningSmart(t) || ((isArray(t) || isVector(t)) && !t.adapter && ownsSmart(t.of));
}

/**
 * デストラクタを呼ぶ必要のあるクラス（自分のデストラクタ・デストラクタを呼ぶフィールド・基底クラス）。
 * フィールドは、クラスの配列・デストラクタを呼ぶ要素の vector・スマートポインタも数える（ADR-047）
 */
export function classDtor(st) {
  if (!isStruct(st)) return false;
  const elem = (t) => (isArray(t) ? elem(t.of) : t);
  return !!st.cls?.ovs.get(`~${st.tag}`) || st.fields.some(f => classDtor(elem(f.type)) || ownsDtor(f.type)) || classDtor(st.base);
}

/**
 * スコープの終わりなどに中身を壊す必要のある値の型：スマートポインタ（ADR-046）と、デストラクタを呼ぶ要素の
 * vector・deque・queue・stack（ADR-047）、それらの配列。クラスの値そのもの（classDtor）は含まない
 */
export function ownsDtor(t) {
  if (ownsSmart(t)) return true;
  if (isArray(t)) return ownsDtor(t.of);
  if (isVector(t) && (!t.adapter || t.adapter === 'queue' || t.adapter === 'stack')) return classDtor(t.of) || ownsDtor(t.of);
  return false;
}

/** C の <stdatomic.h> の総称の関数と引数の数（ADR-048 段階 3 ★13。memory_order を指定する _explicit の関数はまだ） */
/** C++ の goto が飛び越えてよい宣言（初期化子もコンストラクタもない、数・ポインタ・C の構造体とその配列。ADR-049） */
function trivialDecl(d) {
  if (d.init || d.vecInit || d.mapInit || d.ctor !== undefined || d.syncArgs !== undefined || d.streamInit !== undefined || d.bindNames) return false;
  let t = d.ctype;
  while (isArray(t)) t = t.of;
  return isArith(t) || isPointer(t) || t?.kind === 'enum' || (isStruct(t) && !t.cls && !isPair(t));
}

const C_ATOMIC_FUNCS = { atomic_load: 1, atomic_store: 2, atomic_init: 2, atomic_exchange: 2, atomic_fetch_add: 2, atomic_fetch_sub: 2,
  atomic_fetch_and: 2, atomic_fetch_or: 2, atomic_fetch_xor: 2 };

/** <string.h>・<strings.h> の、ISO C にはないが gcc（glibc）で使える関数（XR-085）。まだ対応していない */
const POSIX_STRING_LATER = new Set(['strcasecmp', 'strncasecmp', 'strndup', 'strnlen', 'stpcpy', 'stpncpy', 'strsep', 'strtok_r', 'strsignal', 'memccpy', 'mempcpy', 'bzero', 'bcopy', 'index', 'rindex']);

const CPP_FUNCS = {
  move: { params: ['move'], ret: null },   // std::move（ADR-046）
  // スレッド（ADR-048）：ref・cref は std::thread に渡す引数の中だけ
  'this_thread::sleep_for': { params: ['thread'], ret: T.void }, 'this_thread::yield': { params: ['thread'], ret: T.void },
  'this_thread::get_id': { params: ['thread'], ret: T.void }, 'this_thread::sleep_until': { params: ['thread'], ret: T.void },
  ref: { params: ['thread'], ret: T.void }, cref: { params: ['thread'], ret: T.void },
  async: { params: ['thread'], ret: null }, lock: { params: ['thread'], ret: T.void },   // 段階 2（ADR-048 の追記）
  // <algorithm>（ADR-009 の追記 5c）：範囲は v.begin(), v.end() か、配列の a, a + n
  sort: { params: ['range'], ret: T.void },
  reverse: { params: ['range'], ret: T.void },
  // 範囲を調べる関数（ADR-038）：範囲は vector・string のイテレーターか、配列のポインタ。戻り値はイテレーター（count は数、binary_search は真偽）
  find: { params: ['algo'], ret: null }, count: { params: ['algo'], ret: T.long }, binary_search: { params: ['algo'], ret: T.bool },
  lower_bound: { params: ['algo'], ret: null }, upper_bound: { params: ['algo'], ret: null },
  max_element: { params: ['algo'], ret: null }, min_element: { params: ['algo'], ret: null },
  // 関数を渡すアルゴリズムと、組で使う書き換えるアルゴリズム・<numeric>（ADR-045）
  find_if: { params: ['algo2'], ret: null }, find_if_not: { params: ['algo2'], ret: null }, count_if: { params: ['algo2'], ret: T.long },
  all_of: { params: ['algo2'], ret: T.bool }, any_of: { params: ['algo2'], ret: T.bool }, none_of: { params: ['algo2'], ret: T.bool },
  for_each: { params: ['algo2'], ret: T.void }, transform: { params: ['algo2'], ret: null }, remove_if: { params: ['algo2'], ret: null },
  fill: { params: ['algo2'], ret: T.void }, copy: { params: ['algo2'], ret: null }, remove: { params: ['algo2'], ret: null }, unique: { params: ['algo2'], ret: null },
  accumulate: { params: ['algo2'], ret: null }, iota: { params: ['algo2'], ret: T.void }, gcd: { params: ['algo2'], ret: null }, lcm: { params: ['algo2'], ret: null },
  // <iterator>（ADR-038）
  distance: { params: ['iterfn'], ret: T.long }, next: { params: ['iterfn'], ret: null }, prev: { params: ['iterfn'], ret: null }, advance: { params: ['iterfn'], ret: T.void },
  max: { params: ['same', 'same'], ret: null },
  min: { params: ['same', 'same'], ret: null },
  swap: { params: ['lvalue-same', 'lvalue-same'], ret: T.void },
  getline: { params: ['istream', 'lvalue-string'], ret: T.istream },
  to_string: { params: ['arith'], ret: T.string },
  stoi: { params: ['text'], ret: T.int },
  stod: { params: ['text'], ret: T.double },
  make_pair: { params: ['pair'], ret: null },   // <utility>（ADR-033。makePair）
};

/**
 * 型の違う 2 つの pair の、g++ の書き方（テンプレートの違いだけを見せる：pair<[...],int> と pair<[...],std::__cxx11::basic_string<char>>。
 * 同じ引数は [...]、std:: と , のあとの空白を付けない。ADR-033）
 */
function pairDiff(a, b) {
  const xs = [], ys = [];
  a.fields.forEach((f, i) => {
    const ft = f.type, gt = b.fields[i].type;
    if (sameType(ft, gt)) { xs.push('[...]'); ys.push('[...]'); return; }
    if (isPair(ft) && isPair(gt)) { const [x, y] = pairDiff(ft, gt); xs.push(x); ys.push(y); return; }
    xs.push(gppFull(ft).replace(/> >/g, '>>')); ys.push(gppFull(gt).replace(/> >/g, '>>'));
  });
  return [`pair<${xs.join(',')}>`, `pair<${ys.join(',')}>`];
}

/** < と == で比べられる pair か（first・second が数・文字列・比べられる pair。ADR-033） */
function pairComparable(t) {
  return isPair(t) && t.fields.every(f => isArith(f.type) || isStringType(f.type) || pairComparable(f.type));
}

/** クラス（と基底クラス）の型変換の演算子の一覧（ADR-015）。派生クラスの同じ名前のものを先に */
function classConversions(st) {
  const out = [];
  for (let t = st; t; t = t.base) {
    for (const [name, ovs] of t.cls?.ovs ?? []) {
      if (!name.startsWith('operator ') || out.some(c => c.name === name)) continue;
      const ov = ovs[0];
      out.push({ name, ov, owner: t, type: ov.type.ret, explicit: !!ov.node?.explicit });
    }
  }
  return out;
}

/**
 * 引数 a を引数の型 p に渡すときの順位（多重定義の選び方。0：完全に一致、1：格上げ、2：変換、Infinity：渡せない）
 */
function convRank(a, p) {
  const at = a.ctype;
  if (isRef(p)) {
    if (isStream(p.to) && streamFits(at, p.to)) return at === p.to ? 0 : 1;   // ostream &os に cout・os << … の結果（Phase 7c）
    if (a.lvalue && !isArray(at) && sameType(at, p.to)) return 0;
    if (a.lvalue && isStruct(p.to) && isBaseOf(p.to, at)) return 2;   // 派生クラスの変数 → 基底クラスの参照（変換。Phase 7）
    if (!p.isConst) return Infinity;
    return convRank({ ...a, lvalue: false }, p.to);
  }
  const from = decay(at);
  if (sameType(from, p)) return 0;
  if (isStruct(p) && isBaseOf(p, from)) return 2;   // 派生クラスの値 → 基底クラス（Phase 7）
  if (isPointer(p) && isPointer(from) && isStruct(p.to) && isBaseOf(p.to, from.to)) return 2;
  if (isStringType(p)) return strLike(from) ? 2.5 : Infinity;   // char * → std::string（コンストラクタによる変換。標準の変換より後）
  if (isStruct(from) && from.cls && isArith(p)) {
    // 型変換の演算子による変換（ユーザー定義の変換。標準の変換より後。ADR-015）：同じ演算子を通るなら、そのあとの標準の変換で比べる
    const cs = classConversions(from).filter(c => !c.explicit);
    if (!cs.length) return Infinity;
    const after = Math.min(...cs.map(c => convRank({ ctype: c.type, lvalue: false }, p)));
    return 2.5 + after / 10;
  }
  if (isArith(from) && isArith(p)) {
    if (p === T.int && isInteger(from) && from.rank < T.int.rank) return 1;   // bool・char・short → int
    if (p === T.double && from === T.float) return 1;
    return 2;
  }
  if (isPointer(p) && isPointer(from) && (isVoid(p.to) || sameType(p.to, from.to))) return 2;
  if (isPointer(p) && isInteger(from) && isNullConstant(a)) return 2;
  if (p === T.bool && isPointer(from)) return 2;
  if ((isPointer(from) && isInteger(p)) || (isInteger(from) && isPointer(p))) return 3;   // g++ は -fpermissive の候補にする
  return Infinity;
}

/** unordered_map・unordered_set のバケツのメソッド（ADR-040） */
const HASH_SIGS = { bucket_count: [[], T.ulong], load_factor: [[], T.float], reserve: [[T.ulong], T.void], rehash: [[T.ulong], T.void] };
/** unordered_map・unordered_set の本物にあるメンバー関数のうち、map・set にないもの（ないメソッドと「まだ」を分ける。ADR-040） */
const UNORDERED_REAL = ['begin', 'end', 'cbegin', 'cend', 'find', 'max_load_factor', 'hash_function', 'key_eq', 'bucket', 'bucket_size', 'max_bucket_count', 'get_allocator'];

/** g++ の診断の型の書き方（int*・const char*。ポインタの * の前に空白を置かない） */
export function gppTypeName(t) {
  if (isStringType(t)) return 'std::string';
  if (isIter(t)) return gppIterImpl(t);   // ADR-038
  if (t?.kind === 'lambda') return lambdaGpp(t.lambda);   // decltype(cmp)（ADR-037）
  if (isAdapter(t)) return gppAdapter(t, gppTypeName);   // ADR-034
  if (isVector(t)) return `std::${t.deque ? 'deque' : 'vector'}<${gppTypeName(t.of)}>`;
  if (isSmart(t)) return `std::${t.smart}_ptr<${gppTypeName(t.of)}>`;   // ADR-046
  // スレッド（ADR-048）
  if (isStream(t) && t.sstream) return `std::${t.name}`;   // ADR-052
  if (t?.kind === 'thread' || t?.kind === 'mutex') return `std::${t.kind}`;
  if (t?.kind === 'lock') return t.scoped ? `std::scoped_lock<${Array(t.n ?? 1).fill('std::mutex').join(', ')}>` : `std::${t.guard ? 'lock_guard' : 'unique_lock'}<std::mutex>`;
  if (t?.kind === 'condvar') return 'std::condition_variable';   // 段階 2（ADR-048 の追記）
  if (t?.kind === 'future' || t?.kind === 'promise') return `std::${t.kind}<${gppTypeName(t.of)}>`;
  if (t?.kind === 'deferlock') return 'const std::defer_lock_t';
  if (t?.kind === 'launch') return 'std::launch';
  if (t?.kind === 'atomic') return `std::atomic<${gppTypeName(t.of)}>`;
  if (t?.kind === 'duration') return `std::chrono::duration<long int${t.ratio ? `, std::ratio<${t.ratio}>` : ''}>`;
  if (isMap(t)) return `std::${t.unordered ? 'unordered_map' : 'map'}<${gppTypeName(t.key)}, ${gppTypeName(t.val)}>`;
  if (isPair(t)) return `std::pair<${t.mapPair ? 'const ' : ''}${gppTypeName(t.fields[0].type)}, ${gppTypeName(t.fields[1].type)}>`;   // ADR-033（map の要素はキーが const。ADR-040 で見つけた）
  // g++ は int*・const V& と書く。bool は bool（_Bool は C の名前。g++ の文面には出ない。ADR-014 で見つけた）
  // 関数の型の引数は、gcc（C）は「int,  int」と空白を 2 つ、g++ は「int, int」と 1 つ書き、引数のない関数は g++ では「()」（ADR-045 の追記）
  return gccTypeName(t).replace(/ \*/g, '*').replace(/ &$/, '&').replace(/\b_Bool\b/g, 'bool').replace(/,  /g, ', ').replace(/\(void\)/g, '()');
}

/**
 * g++ の診断の、イテレーターの中身の型（ADR-038）：__gnu_cxx::__normal_iterator<const int*, std::vector<int> >・
 * std::_Rb_tree_const_iterator<int>（set はいつも const）・std::_Rb_tree_iterator<std::pair<const K, V> >
 */
function gppIterImpl(t) {
  if (t.forward) {   // unordered（ADR-040）：std::__detail::_Node_iterator<値の型, 要素が const か, ハッシュを覚えるか>
    const u = unorderedParts(t.cont);
    return close(`std::__detail::_Node_${t.isConst ? 'const_' : ''}iterator<${u.V}, ${u.constIters}, ${u.cache}`);
  }
  if (t.random && t.cont.deque) return close(`std::_Deque_iterator<${gppFull(t.to)}, ${t.isConst ? 'const ' : ''}${gppFull(t.to)}&, ${t.isConst ? 'const ' : ''}${gppFull(t.to)}*`);   // ADR-043
  if (t.random) return close(`__gnu_cxx::__normal_iterator<${t.isConst ? 'const ' : ''}${gppFull(t.to)}*, ${gppFull(t.cont)}`);
  const pair = isMap(t.cont) ? close(`std::pair<const ${gppFull(t.cont.key)}, ${gppFull(t.cont.val)}`) : gppFull(t.to);
  return close(`std::_Rb_tree_${t.elemConst ? 'const_' : ''}iterator<${pair}`);
}

/** g++ の診断の、イテレーターの型の名前（'std::vector<int>::iterator'。map・set は {aka …} 付き。cannot convert の文面。ADR-038） */
function iterTypedefQuoted(t) {
  const n = `${gppFull(t.cont)}::${t.isConst ? 'const_iterator' : 'iterator'}`;
  if (t.random && t.cont.deque) return `'${n}' {aka '${close(`std::_Deque_base<${gppFull(t.to)}, ${close(`std::allocator<${gppFull(t.to)}`)}`)}::${t.isConst ? 'const_iterator' : 'iterator'}'}`;   // ADR-043
  if (t.random) return `'${n}'`;
  if (t.forward) {   // unordered（ADR-040）：{aka 'std::__detail::_Insert_base<…>::iterator'}
    const u = unorderedParts(t.cont), K = u.K, V = u.V;
    const base = close(`std::__detail::_Insert_base<${K}, ${V}, ${close(`std::allocator<${V}`)}, std::__detail::${isMap(t.cont) ? '_Select1st' : '_Identity'}, ${close(`std::equal_to<${K}`)}, ${close(`std::hash<${K}`)}, std::__detail::_Mod_range_hashing, std::__detail::_Default_ranged_hash, std::__detail::_Prime_rehash_policy, std::__detail::_Hashtable_traits<${u.cache}, ${u.constIters}, true>`);
    return `'${n}' {aka '${base}::${t.isConst ? 'const_iterator' : 'iterator'}'}`;
  }
  const K = isMap(t.cont) ? gppFull(t.cont.key) : gppFull(t.cont.of);
  const V = isMap(t.cont) ? close(`std::pair<const ${K}, ${gppFull(t.cont.val)}`) : K;
  const sel = isMap(t.cont) ? close(`std::_Select1st<${V}`) : close(`std::_Identity<${K}`);
  const cmp = isMap(t.cont) || t.cont.cmp === 'less' ? close(`std::less<${K}`) : typeof t.cont.cmp === 'string' ? close(`std::${t.cont.cmp}<${K}`) : gppFull(t.cont.cmp);
  return `'${n}' {aka '${close(`std::_Rb_tree<${K}, ${V}, ${sel}, ${cmp}, ${close(`std::allocator<${V}`)}`)}::${t.elemConst ? 'const_iterator' : 'iterator'}'}`;
}

/**
 * unordered_map・unordered_set の、g++ の診断に出る中の型の部品（ADR-040）：K はキーの型、V は要素の型（map は pair<const K, V>）、
 * constIters は要素がいつも const か（set）、cache はハッシュの値を覚えるか（libstdc++ はハッシュが速くない string のとき覚える）
 */
function unorderedParts(c) {
  const K = isMap(c) ? gppFull(c.key) : gppFull(c.of);
  const V = isMap(c) ? close(`std::pair<const ${K}, ${gppFull(c.val)}`) : K;
  return { K, V, constIters: !isMap(c), cache: isStringType(isMap(c) ? c.key : c.of) };
}

/** g++ の診断の、関数の引数の並びの型（名前で書いたイテレーターは std::vector<int>::iterator。ADR-038） */
function gppArg(t) {
  t = decay(t);
  return isIter(t) && t.named ? `${gppFull(t.cont)}::${t.isConst ? 'const_iterator' : 'iterator'}` : gppTypeName(t);
}

/** ポインタと整数の間の変換か（g++ は -fpermissive の候補にし、push(const char [2]) のように名前だけで書く。ADR-034） */
const permissive = (from, to) => (isPointer(from) && isInteger(to)) || (isInteger(from) && isPointer(to));

/** g++ の診断の queue などの型（既定の型引数は書かない：std::queue<int>・std::priority_queue<int, std::vector<int>, std::greater<int> >。ADR-034） */
function gppAdapter(t, name) {
  const of = name(t.of);
  if (t.unordered) return close(`std::unordered_set<${of}`);   // ADR-040
  const cmp = !t.cmp ? null : typeof t.cmp === 'string' ? close(`std::${t.cmp}<${of}`) : name(t.cmp);   // 自分で書いた比べ方の型（ADR-036）
  if (t.adapter === 'priority_queue' && t.cmp !== 'less') return close(`std::priority_queue<${of}, ${close(`std::vector<${of}`)}, ${cmp}`);
  if (t.adapter === 'set' && t.cmp !== 'less') return close(`std::${t.multi ? 'multiset' : 'set'}<${of}, ${cmp}`);
  if (t.multi) return close(`std::multiset<${of}`);   // ADR-042
  return close(`std::${t.adapter}<${of}`);
}

/** g++ の診断の、型の書き下し（std::string は std::__cxx11::basic_string<char>、入れ子の > の間に空白。ADR-025） */
export function gppFull(t) {
  if (isStringType(t)) return 'std::__cxx11::basic_string<char>';
  if (isAdapter(t)) return gppAdapter(t, gppFull);   // ADR-034
  if (isVector(t)) return close(`std::${t.deque ? 'deque' : 'vector'}<${gppFull(t.of)}`);
  if (isSmart(t)) return close(`std::${t.smart}_ptr<${gppFull(t.of)}`);   // ADR-046
  if (isMap(t)) return close(`std::${t.unordered ? 'unordered_map' : 'map'}<${gppFull(t.key)}, ${gppFull(t.val)}`);
  if (isPair(t)) return close(`std::pair<${t.mapPair ? 'const ' : ''}${gppFull(t.fields[0].type)}, ${gppFull(t.fields[1].type)}`);
  return gppTypeName(t);
}

/** g++ の診断の、参照の型（'int&'・'std::string&' {aka 'std::__cxx11::basic_string<char>&'}。ADR-025） */
function refQuoted(t) {
  return isStringType(t) ? "'std::string&' {aka 'std::__cxx11::basic_string<char>&'}" : `'${gppFull(t)}&'`;
}

/** g++ の診断の、const を付けた型（'const int'・'const std::string' {aka …}。ADR-025） */
function constTypeQuoted(t) {
  return isStringType(t) ? "'const std::string' {aka 'const std::__cxx11::basic_string<char>'}" : `'const ${gppFull(t)}'`;
}

/** g++ の診断の、ラムダ式の型（main()::<lambda(const std::string&, const std::string&)>。ADR-037） */
function lambdaGpp(L) {
  const p = (t) => (isRef(t) ? `${t.isConst ? 'const ' : ''}${gppTypeName(t.to)}&` : gppTypeName(t));
  return `${L.ownerName ? `${L.ownerName}()::` : ''}<lambda(${(L.ctype?.fn.params ?? []).map(p).join(', ')})>`;
}

/** テンプレートの引数の並びを閉じる（vector<vector<int> > のように、> が続くときは空白を挟む） */
function close(s) {
  return s.endsWith('>') ? `${s} >` : `${s}>`;
}

/** g++ の診断の、引用符で囲んだ型（std::string は 'std::string' {aka 'std::__cxx11::basic_string<char>'}） */
export function gppQuoted(t) {
  if (isIter(t) && t.named) return iterTypedefQuoted(t);   // ADR-038
  return isStringType(t) ? "'std::string' {aka 'std::__cxx11::basic_string<char>'}" : `'${gppTypeName(t)}'`;
}

/** 式の中の { … }（s.erase({3, 1}) の引数。型は使う所で決まるので、先に式として読まない。ADR-033） */
const isBrace = (e) => e?.type === 'ArrayExpression' || !!e?.initList;

/** ヌルポインタの定数（0・NULL）か */
export function isNullConstant(e) {
  let c = e;
  while (c.type === 'CastExpression' && (isInteger(c.targetType) || isPointer(c.targetType) && isVoid(c.targetType.to))) c = c.argument;
  return c.type === 'Literal' && isInteger(c.ctype) && Number(c.value) === 0;
}

/** AST に型を付け、コンパイルエラーを見つける */
export function check(ast) {
  try { new Checker(ast).run(); } catch (e) {
    if (!(e instanceof CCompileError || e instanceof CSyntaxError)) throw e;
    let pm = null;
    throw laterSyntaxError(ast.source, ast.lang, e, (pos) => (pm ??= positionMapper(ast.source)).loc(pos), true) ?? e;
  }
  return ast;
}

/** auto・auto & の戻り値の型か（まだ本体から決めていない。ADR-039） */
function autoRet(t) {
  return t === T.auto || (isRef(t) && t.to === T.auto);
}
