/**
 * builtins.js — C の標準ライブラリ（入門で使うもの）
 *
 * BUILTIN_SIGS は関数の型（静的な検査が使う）と、宣言しているヘッダー。実装 BUILTINS は評価器から
 * (args, ctx) で呼ばれる。args は引数の値（memory.js の値の持ち方。引数の型に変換済み）、
 * ctx は { rt, loc, node, argTypes, load, store }。
 */
import { T, ptr, func, isPointer, isFloating, isInteger, isWide, isCharType, typeName, sameType } from './types.js';
import { noteHeapWrite } from './write-tracking.js';
import { CChar, UNINIT, makePtr, movePtr, makeStorage, readCString, decodeBytes, ptrAddr, isPtr, isVarRef, copyAggregate, scalarRange, rangesOverlap, repeatedByte } from './memory.js';
import { CRuntimeError, ExitSignal } from './errors.js';
import { formatFloat, pad } from './format.js';
import { formatIssue } from './format-spec.js';

const cstr = ptr(T.char);
const vptr = ptr(T.void);
const sig = (header, ret, params, variadic = false) => ({ header, ret, params, variadic });

export const BUILTIN_SIGS = {
  printf: sig('stdio.h', T.int, [cstr], true),
  scanf: sig('stdio.h', T.int, [cstr], true),
  puts: sig('stdio.h', T.int, [cstr]),
  putchar: sig('stdio.h', T.int, [T.int]),
  getchar: sig('stdio.h', T.int, []),
  fgets: sig('stdio.h', cstr, [cstr, T.int, vptr]),
  sprintf: sig('stdio.h', T.int, [cstr, cstr], true),
  snprintf: sig('stdio.h', T.int, [cstr, T.ulong, cstr], true),
  malloc: sig('stdlib.h', vptr, [T.ulong]),
  // 比べ方の関数を受け取る（Phase 6a）。呼び出しは評価器（interpreter.js の librarySearch）が行う
  qsort: sig('stdlib.h', T.void, [vptr, T.ulong, T.ulong, ptr(func(T.int, [vptr, vptr]))]),
  bsearch: sig('stdlib.h', vptr, [vptr, vptr, T.ulong, T.ulong, ptr(func(T.int, [vptr, vptr]))]),
  calloc: sig('stdlib.h', vptr, [T.ulong, T.ulong]),
  realloc: sig('stdlib.h', vptr, [vptr, T.ulong]),
  free: sig('stdlib.h', T.void, [vptr]),
  exit: sig('stdlib.h', T.void, [T.int]),
  abs: sig('stdlib.h', T.int, [T.int]),
  labs: sig('stdlib.h', T.long, [T.long]),
  rand: sig('stdlib.h', T.int, []),
  srand: sig('stdlib.h', T.void, [T.uint]),
  atoi: sig('stdlib.h', T.int, [cstr]),
  atof: sig('stdlib.h', T.double, [cstr]),
  strlen: sig('string.h', T.ulong, [cstr]),
  strcpy: sig('string.h', cstr, [cstr, cstr]),
  strncpy: sig('string.h', cstr, [cstr, cstr, T.ulong]),
  strcat: sig('string.h', cstr, [cstr, cstr]),
  strcmp: sig('string.h', T.int, [cstr, cstr]),
  strncmp: sig('string.h', T.int, [cstr, cstr, T.ulong]),
  strchr: sig('string.h', cstr, [cstr, T.int]),
  strrchr: sig('string.h', cstr, [cstr, T.int]),
  strstr: sig('string.h', cstr, [cstr, cstr]),
  memset: sig('string.h', vptr, [vptr, T.int, T.ulong]),
  memcpy: sig('string.h', vptr, [vptr, vptr, T.ulong]),
  memmove: sig('string.h', vptr, [vptr, vptr, T.ulong]),
  sqrt: sig('math.h', T.double, [T.double]),
  pow: sig('math.h', T.double, [T.double, T.double]),
  fabs: sig('math.h', T.double, [T.double]),
  floor: sig('math.h', T.double, [T.double]),
  ceil: sig('math.h', T.double, [T.double]),
  round: sig('math.h', T.double, [T.double]),
  fmod: sig('math.h', T.double, [T.double, T.double]),
  sin: sig('math.h', T.double, [T.double]),
  cos: sig('math.h', T.double, [T.double]),
  tan: sig('math.h', T.double, [T.double]),
  atan2: sig('math.h', T.double, [T.double, T.double]),
  exp: sig('math.h', T.double, [T.double]),
  log: sig('math.h', T.double, [T.double]),
  log10: sig('math.h', T.double, [T.double]),
  // 逆三角関数・双曲線関数など（XR-085）
  asin: sig('math.h', T.double, [T.double]),
  acos: sig('math.h', T.double, [T.double]),
  atan: sig('math.h', T.double, [T.double]),
  sinh: sig('math.h', T.double, [T.double]),
  cosh: sig('math.h', T.double, [T.double]),
  tanh: sig('math.h', T.double, [T.double]),
  log2: sig('math.h', T.double, [T.double]),
  cbrt: sig('math.h', T.double, [T.double]),
  trunc: sig('math.h', T.double, [T.double]),
  hypot: sig('math.h', T.double, [T.double, T.double]),
  fmin: sig('math.h', T.double, [T.double, T.double]),
  fmax: sig('math.h', T.double, [T.double, T.double]),
  toupper: sig('ctype.h', T.int, [T.int]),
  tolower: sig('ctype.h', T.int, [T.int]),
  isdigit: sig('ctype.h', T.int, [T.int]),
  isalpha: sig('ctype.h', T.int, [T.int]),
  isspace: sig('ctype.h', T.int, [T.int]),
  isupper: sig('ctype.h', T.int, [T.int]),
  islower: sig('ctype.h', T.int, [T.int]),
  isalnum: sig('ctype.h', T.int, [T.int]),
  time: sig('time.h', T.long, [vptr]),
  // スレッドの段階 3（ADR-048 の追記。C の <pthread.h>・<unistd.h>）：評価器が行う（interpreter.js の pthreadCall。スレッドを止めるので）。
  // 属性（pthread_attr_t など）は NULL だけ（受け取る型は void *）
  pthread_create: sig('pthread.h', T.int, [ptr(T.pthread), vptr, ptr(func(vptr, [vptr])), vptr]),
  pthread_join: sig('pthread.h', T.int, [T.pthread, ptr(vptr)]),
  pthread_detach: sig('pthread.h', T.int, [T.pthread]),
  pthread_exit: sig('pthread.h', T.void, [vptr]),
  pthread_mutex_init: sig('pthread.h', T.int, [ptr(T.pthreadMutex), vptr]),
  pthread_mutex_destroy: sig('pthread.h', T.int, [ptr(T.pthreadMutex)]),
  pthread_mutex_lock: sig('pthread.h', T.int, [ptr(T.pthreadMutex)]),
  pthread_mutex_unlock: sig('pthread.h', T.int, [ptr(T.pthreadMutex)]),
  pthread_mutex_trylock: sig('pthread.h', T.int, [ptr(T.pthreadMutex)]),
  pthread_cond_init: sig('pthread.h', T.int, [ptr(T.pthreadCond), vptr]),
  pthread_cond_destroy: sig('pthread.h', T.int, [ptr(T.pthreadCond)]),
  pthread_cond_wait: sig('pthread.h', T.int, [ptr(T.pthreadCond), ptr(T.pthreadMutex)]),
  pthread_cond_signal: sig('pthread.h', T.int, [ptr(T.pthreadCond)]),
  pthread_cond_broadcast: sig('pthread.h', T.int, [ptr(T.pthreadCond)]),
  sleep: sig('unistd.h', T.uint, [T.uint]),
  usleep: sig('unistd.h', T.int, [T.uint]),   // useconds_t。-std=c17 では、最初の #include の前に #define _DEFAULT_SOURCE を書いたときだけ（★12）
};

const num = (v) => (v instanceof CChar ? v.code : typeof v === 'boolean' ? Number(v) : v);
const toBig = (v) => BigInt(num(v));

// ── rand：glibc の random() と同じ列（TYPE_3。srand(1) と同じ状態から始まる） ───────────

export function createRand() {
  const r = new Array(34).fill(0);
  let i = 0;
  const step = () => {
    const v = (r[(i + 34 - 31) % 34] + r[(i + 34 - 3) % 34]) | 0;
    r[i % 34] = v;
    i += 1;
    return v;
  };
  const seed = (s) => {
    s |= 0;
    if (s === 0) s = 1;
    const init = [s];
    for (let k = 1; k < 31; k++) {
      // glibc の srandom_r と同じ計算（Schrage の方法。C の割り算は 0 の方向へ切り捨て）
      const prev = init[k - 1];
      const hi = Math.trunc(prev / 127773), lo = prev % 127773;
      let w = 16807 * lo - 2836 * hi;
      if (w < 0) w += 2147483647;
      init.push(w);
    }
    for (let k = 0; k < 31; k++) r[k] = init[k];
    for (let k = 31; k < 34; k++) r[k] = init[k - 31];
    i = 34;
    for (let k = 34; k < 344; k++) step();
  };
  seed(1);
  return { seed, next: () => step() >>> 1 };
}

// ── printf ─────────────────────────────────────────────────────────────────────

/**
 * 書式の文字列と引数から、出力のバイトの列を作る。
 * 書式と引数の型は、呼ぶ前に formatIssue で照らし合わせてある（指定の数だけ引数があり、型が合い、対応している指定だけ）
 */
export function formatPrintf(fmtCodes, args, types, loc) {
  const out = [];
  const pushStr = (s) => { for (const b of new TextEncoder().encode(s)) out.push(b); };
  let ai = 0;
  const nextArg = () => {
    const i = ai++;
    return { v: args[i], t: types[i] };
  };
  for (let i = 0; i < fmtCodes.length; i++) {
    const c = fmtCodes[i];
    if (c !== 37) { out.push(c); continue; }   // '%'
    let j = i + 1;
    const ch = () => String.fromCharCode(fmtCodes[j]);
    const f = { minus: false, plus: false, space: false, zero: false, alt: false, width: 0 };
    for (;; j++) {
      const x = ch();
      if (x === '-') f.minus = true; else if (x === '+') f.plus = true; else if (x === ' ') f.space = true;
      else if (x === '0') f.zero = true; else if (x === '#') f.alt = true; else break;
    }
    if (ch() === '*') {
      const w = Number(num(nextArg().v));
      if (w < 0) { f.minus = true; f.width = -w; } else f.width = w;
      j++;
    } else while (/[0-9]/.test(ch())) f.width = f.width * 10 + Number(ch()), j++;
    let prec = null;
    if (ch() === '.') {
      j++;
      prec = 0;
      if (ch() === '*') { prec = Number(num(nextArg().v)); if (prec < 0) prec = null; j++; } else while (/[0-9]/.test(ch())) prec = prec * 10 + Number(ch()), j++;
    }
    let len = '';
    while (/[hlLzjt]/.test(ch())) len += ch(), j++;
    const conv = ch();
    i = j;
    if (conv === '%') { out.push(37); continue; }
    const intText = (big, signed) => {
      const neg = signed && big < 0n;
      let digits = (neg ? -big : big).toString(conv === 'x' || conv === 'X' ? 16 : conv === 'o' ? 8 : 10);
      if (conv === 'X') digits = digits.toUpperCase();
      if (prec !== null) digits = prec === 0 && big === 0n ? '' : digits.padStart(prec, '0');
      let prefix = '';
      if (f.alt && big !== 0n && (conv === 'x' || conv === 'X')) prefix = conv === 'x' ? '0x' : '0X';
      if (f.alt && conv === 'o' && !digits.startsWith('0')) digits = `0${digits}`;
      return pad(digits, neg, signed ? f : { ...f, plus: false, space: false }, prefix, prec === null);
    };
    const bits = len === 'hh' ? 8 : len === 'h' ? 16 : len === 'l' || len === 'll' || len === 'z' || len === 'j' || len === 't' ? 64 : 32;
    switch (conv) {
      case 'd': case 'i': {
        const { v } = nextArg();
        pushStr(intText(BigInt.asIntN(bits, toBig(v)), true));
        break;
      }
      case 'u': case 'x': case 'X': case 'o': {
        const { v } = nextArg();
        pushStr(intText(BigInt.asUintN(bits, toBig(v)), false));
        break;
      }
      case 'c': {
        const { v } = nextArg();
        const b = Number(BigInt.asUintN(8, toBig(v)));
        const s = pad('\u0000', false, f, '', false);
        for (const x of new TextEncoder().encode(s)) out.push(x === 0 ? b : x);
        break;
      }
      case 's': {
        const { v } = nextArg();
        if (v === null) { pushStr(pad('(null)', false, f, '', false)); break; }
        const codes = readCString(v, loc, prec ?? Infinity);   // 精度があれば、その数までしか読まない（終わりの \0 がなくてもよい）
        const fill = Math.max(0, f.width - codes.length);
        if (!f.minus) for (let k = 0; k < fill; k++) out.push(32);
        out.push(...codes);
        if (f.minus) for (let k = 0; k < fill; k++) out.push(32);
        break;
      }
      case 'f': case 'F': case 'e': case 'E': case 'g': case 'G': {
        const { v } = nextArg();
        const x = Number(num(v));
        const body = formatFloat(conv, x, prec ?? 6, f.alt);
        // NaN は -nan と表示する：x86 では計算で生まれる NaN（0.0 / 0.0・sqrt(-1)・inf - inf）の符号は負で、glibc は -nan と書く。
        // JS の数は NaN の符号を持てないので、符号のない NaN（-(0.0 / 0.0)・fabs・NAN の nan）も -nan になる（tests/format.test.js）
        pushStr(pad(body, x < 0 || Object.is(x, -0) || Number.isNaN(x), f, '', Number.isFinite(x)));
        break;
      }
      case 'p': {
        const { v } = nextArg();
        pushStr(pad(v === null ? '(nil)' : `0x${ptrAddr(v).toString(16)}`, false, { ...f, zero: false }, ''));
        break;
      }
    }
  }
  return out;
}

/** 書式が文字列リテラルでないとき（char *fmt）、実行時に書式と引数の型を照らし合わせる。リテラルなら静的な検査で済んでいる */
function checkFormat(fn, fmt, types, ctx) {
  const issue = formatIssue(fn, fmt, types, ctx.node.arguments.slice(1));
  if (issue) throw new CRuntimeError('other', issue.ja, ctx.loc, issue.en);
}

// ── scanf ──────────────────────────────────────────────────────────────────────

/** 入力欄の内容を読む位置を持つ */
export class InputBuffer {
  constructor(text) { this.bytes = [...new TextEncoder().encode(text)]; this.pos = 0; }
  peek() { return this.pos < this.bytes.length ? this.bytes[this.pos] : -1; }
  get() { return this.pos < this.bytes.length ? this.bytes[this.pos++] : -1; }
  skipSpace() { while (isSpaceCode(this.peek())) this.pos++; }
}
const isSpaceCode = (c) => c === 32 || (c >= 9 && c <= 13);

function scanfImpl(fmtCodes, ptrs, types, ctx) {
  const inp = ctx.rt.input;
  let assigned = 0, ai = 0;
  const storeTo = (value, elemType) => {
    const p = ptrs[ai];
    const t = types[ai]?.to;
    ai++;
    if (!isPtr(p)) throw new CRuntimeError('other', 'scanf には、値を入れる場所のアドレス（&x）を渡します', ctx.loc, "format expects argument of pointer type");
    ctx.store(p, t, ctx.convert(value, elemType, t));
    assigned++;
  };
  for (let i = 0; i < fmtCodes.length; i++) {
    const c = fmtCodes[i];
    if (isSpaceCode(c)) { inp.skipSpace(); continue; }
    if (c !== 37) {
      if (inp.peek() === c) { inp.get(); continue; }
      return assigned;
    }
    let j = i + 1;
    const ch = () => String.fromCharCode(fmtCodes[j]);
    const suppress = ch() === '*';   // %*d：読んで捨てる（数えない）
    if (suppress) j++;
    let width = 0;
    while (/[0-9]/.test(ch())) width = width * 10 + Number(ch()), j++;
    let len = '';
    while (/[hlL]/.test(ch())) len += ch(), j++;
    const conv = ch();
    i = j;
    if (conv === '%') { inp.skipSpace(); if (inp.peek() === 37) { inp.get(); continue; } return assigned; }
    if (conv !== 'c') inp.skipSpace();
    if (inp.peek() === -1) return assigned === 0 ? -1 : assigned;
    // 幅（width）の文字数まで、pred に合う文字を読む
    let left = width || Infinity;
    const take = (pred) => {
      if (left > 0 && inp.peek() !== -1 && pred(inp.peek())) { left--; return String.fromCharCode(inp.get()); }
      return '';
    };
    const digitsOf = (base) => (b) => (base === 16 ? /[0-9a-fA-F]/ : base === 8 ? /[0-7]/ : /[0-9]/).test(String.fromCharCode(b));
    if ('diuxo'.includes(conv)) {
      const base = conv === 'x' ? 16 : conv === 'o' ? 8 : 10;
      let sign = take(b => b === 43 || b === 45);
      let digits = '';
      for (let d; (d = take(digitsOf(base)));) digits += d;
      if (!digits) return assigned;
      const v = BigInt.asIntN(64, BigInt(base === 16 ? `0x${digits}` : base === 8 ? `0o${digits}` : digits) * (sign === '-' ? -1n : 1n));
      if (!suppress) storeTo(v, T.long);
    } else if ('feg'.includes(conv)) {
      // glibc の strtod と同じく、読める所まで：[+-] 数字 [. 数字] [e [+-] 数字]
      let t = take(b => b === 43 || b === 45);
      const digit = digitsOf(10);
      for (let d; (d = take(digit));) t += d;
      const dot = take(b => b === 46);
      if (dot) { t += dot; for (let d; (d = take(digit));) t += d; }
      if (!/[0-9]/.test(t)) return assigned;
      const e = take(b => b === 101 || b === 69);
      if (e) {
        let ex = take(b => b === 43 || b === 45);
        let ed = '';
        for (let d; (d = take(digit));) ed += d;
        if (ed) t += `e${ex}${ed}`;   // e のあとに数字がなければ、e までで止める（読んだ e は戻せないので捨てる）
      }
      if (!suppress) storeTo(Number(t), T.double);
    } else if (conv === 'c') {
      const n = width || 1;
      const codes = [];
      while (codes.length < n && inp.peek() !== -1) codes.push(inp.get());
      if (codes.length < n) return assigned === 0 ? -1 : assigned;
      if (suppress) continue;
      if (n === 1) { storeTo(codes[0], T.int); continue; }
      const p = ptrs[ai++];
      writeBytes(ctx, p, codes);
      assigned++;
    } else {
      // 残りは %s（ほかの指定は、呼ぶ前に formatIssue が「まだ対応していません」で止めている）
      const codes = [];
      while (codes.length < left && inp.peek() !== -1 && !isSpaceCode(inp.peek())) codes.push(inp.get());
      if (suppress) continue;
      const p = ptrs[ai++];
      writeBytes(ctx, p, [...codes, 0]);
      assigned++;
    }
  }
  return assigned;
}

// ── 文字列の関数 ───────────────────────────────────────────────────────────────

function writeBytes(ctx, p, codes) {
  codes.forEach((b, k) => ctx.store(movePtr(p, k, T.char), T.char, new CChar((b << 24) >> 24)));
}

const signedByte = (b) => (b << 24) >> 24;
const cmpBytes = (a, b, n = Infinity) => {
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x - y;   // glibc は差（unsigned char として）を返す。符号だけ比べる
    if (x === 0) return 0;
  }
  return 0;
};

/** memcpy・memmove：写す元と先の範囲のスカラーが同じ並び（位置と型）なら、値を写す */
function copyRange(args, ctx, fn) {
  const [dst, src] = args;
  const n = Number(args[2]);
  if (fn === 'memcpy' && rangesOverlap(dst, src, n)) {
    throw new CRuntimeError('other', 'memcpy の写す元と写す先が重なっています（重なるときの結果は決まりません。memmove を使います）', ctx.loc,
      "memcpy-param-overlap: memory ranges overlap");
  }
  const from = scalarRange(src, n, ctx.loc, { writing: false, fn });
  const to = scalarRange(dst, n, ctx.loc, { writing: true, fn });
  const same = from.length === to.length && from.every((x, i) => x.rel === to[i].rel && (sameType(x.type, to[i].type) || isInteger(x.type) && isInteger(to[i].type) && x.type.size === to[i].type.size || isPointer(x.type) && isPointer(to[i].type)));
  if (!same) {
    throw new CRuntimeError('unsupported', `${fn} で、型の違う場所どうしを写すことは、まだ対応していません（同じ型の配列・構造体どうしは写せます）`, ctx.loc,
      `${fn} between objects of different types is not supported`);
  }
  const values = from.map(x => x.ref.get());   // 先に全部読む（memmove の重なり）
  to.forEach((x, i) => x.ref.set(values[i]));
  return dst;
}

// ── 実装 ───────────────────────────────────────────────────────────────────────

/** 確保する領域：型 elem（静的な検査が付けた。分からなければ unsigned char）の配列。構造体 1 つ分なら構造体そのもの */
function allocate(ctx, size, fill) {
  const rt = ctx.rt;
  let elem = ctx.node.allocType ?? T.uchar;
  if (elem.kind === 'void') elem = T.uchar;
  const n = Number(size);
  if (n > 1 << 24) throw new CRuntimeError('unsupported', `確保する大きさ（${n} バイト）が大きすぎます`, ctx.loc, 'requested allocation size exceeds maximum supported size');
  const count = Math.floor(n / elem.size);
  const type = elem.kind === 'struct' && count === 1 ? elem : { kind: 'array', of: elem, length: count, size: count * elem.size, align: elem.align };
  const meta = rt.alloc.meta(type, 'heap', null);
  meta.bytes = n;
  meta.allocLine = ctx.loc?.line ?? null;   // 解放し忘れの知らせに使う
  const block = makeStorage(type, fill, meta);
  rt.alloc.heapBlocks.push(block);
  return makePtr(block, 0, elem);
}

export const BUILTINS = {
  // qsort・bsearch は比べ方の関数（ユーザーの関数）を呼ぶので、評価器が行う（interpreter.js）。ここは画面に見せる呼び出し先
  qsort() { throw new Error('qsort は評価器が行う'); },
  // スレッドの段階 3（ADR-048 の追記）：評価器が行う（interpreter.js の pthreadCall）。ここは画面に見せる呼び出し先
  pthread_create() { throw new Error('pthread_create は評価器が行う'); },
  pthread_join() { throw new Error('pthread_join は評価器が行う'); },
  pthread_detach() { throw new Error('pthread_detach は評価器が行う'); },
  pthread_exit() { throw new Error('pthread_exit は評価器が行う'); },
  pthread_mutex_init() { throw new Error('pthread_mutex_init は評価器が行う'); },
  pthread_mutex_destroy() { throw new Error('pthread_mutex_destroy は評価器が行う'); },
  pthread_mutex_lock() { throw new Error('pthread_mutex_lock は評価器が行う'); },
  pthread_mutex_unlock() { throw new Error('pthread_mutex_unlock は評価器が行う'); },
  pthread_mutex_trylock() { throw new Error('pthread_mutex_trylock は評価器が行う'); },
  pthread_cond_init() { throw new Error('pthread_cond_init は評価器が行う'); },
  pthread_cond_destroy() { throw new Error('pthread_cond_destroy は評価器が行う'); },
  pthread_cond_wait() { throw new Error('pthread_cond_wait は評価器が行う'); },
  pthread_cond_signal() { throw new Error('pthread_cond_signal は評価器が行う'); },
  pthread_cond_broadcast() { throw new Error('pthread_cond_broadcast は評価器が行う'); },
  sleep() { throw new Error('sleep は評価器が行う'); },
  usleep() { throw new Error('usleep は評価器が行う'); },
  bsearch() { throw new Error('bsearch は評価器が行う'); },
  printf(args, ctx) {
    const fmt = readCString(args[0], ctx.loc);
    checkFormat('printf', fmt, ctx.argTypes.slice(1), ctx);
    const bytes = formatPrintf(fmt, args.slice(1), ctx.argTypes.slice(1), ctx.loc);
    ctx.rt.write(bytes);
    return bytes.length;
  },
  puts(args, ctx) {
    const s = readCString(args[0], ctx.loc);
    ctx.rt.write([...s, 10]);
    return 1;
  },
  putchar(args, ctx) {
    const b = Number(BigInt.asUintN(8, BigInt(num(args[0]))));
    ctx.rt.write([b]);
    return b;
  },
  getchar(args, ctx) {
    return ctx.rt.input.get();
  },
  fgets(args, ctx) {
    // ファイルは扱わない。読むのはいつも入力欄（stdin）。n - 1 文字か、改行（改行も入れる）まで
    const [buf, n] = [args[0], Number(num(args[1]))];
    const inp = ctx.rt.input;
    if (n <= 0 || inp.peek() === -1) return null;
    const codes = [];
    while (codes.length < n - 1 && inp.peek() !== -1) {
      const c = inp.get();
      codes.push(c);
      if (c === 10) break;
    }
    writeBytes(ctx, buf, [...codes, 0]);
    return buf;
  },
  sprintf(args, ctx) {
    const fmt = readCString(args[1], ctx.loc);
    checkFormat('sprintf', fmt, ctx.argTypes.slice(2), ctx);
    const bytes = formatPrintf(fmt, args.slice(2), ctx.argTypes.slice(2), ctx.loc);
    writeBytes(ctx, args[0], [...bytes, 0]);   // 入りきらなければ、範囲の外の書き込みとして止まる
    return bytes.length;
  },
  snprintf(args, ctx) {
    const n = Number(args[1]);
    const fmt = readCString(args[2], ctx.loc);
    checkFormat('snprintf', fmt, ctx.argTypes.slice(3), ctx);
    const bytes = formatPrintf(fmt, args.slice(3), ctx.argTypes.slice(3), ctx.loc);
    if (n > 0) writeBytes(ctx, args[0], [...bytes.slice(0, n - 1), 0]);
    return bytes.length;   // 書けたかどうかによらず、書式の結果の長さ（glibc と同じ）
  },
  scanf(args, ctx) {
    const fmt = readCString(args[0], ctx.loc);
    checkFormat('scanf', fmt, ctx.node.scanfTypes, ctx);
    return scanfImpl(fmt, args.slice(1), ctx.node.scanfTypes, ctx);
  },
  malloc(args, ctx) { return allocate(ctx, args[0], 'uninit'); },
  calloc(args, ctx) { return allocate(ctx, toBig(args[0]) * toBig(args[1]), 'zero'); },
  realloc(args, ctx) {
    const old = args[0];
    const p = allocate(ctx, args[1], 'uninit');
    if (old !== null) {
      // 古い領域の中身を、入るだけ写して解放する
      const ob = old.base, nb = p.base;
      const oldItems = Array.isArray(ob) ? ob : [ob];
      const newItems = Array.isArray(nb) ? nb : [nb];
      for (let i = 0; i < Math.min(oldItems.length, newItems.length); i++) {
        newItems[i] = oldItems[i] && typeof oldItems[i] === 'object' && oldItems[i].__c ? copyAggregate(oldItems[i]) : oldItems[i];
      }
      BUILTINS.free([old], ctx);
    }
    return p;
  },
  free(args, ctx) {
    const p = args[0];
    if (p === null) return undefined;
    if (p === UNINIT) throw new CRuntimeError('uninit', '値を入れていないポインタを free しようとしました', ctx.loc, 'free() of an uninitialized pointer');
    const b = p.base;
    if (isVarRef(b) || b.__c.region !== 'heap' || p.offset !== 0) {
      throw new CRuntimeError('bad-free', 'malloc で確保した領域の先頭でないものを free しようとしました（free できるのは malloc・calloc・realloc が返したポインタだけです）', ctx.loc,
        'attempting free on address which was not malloc()-ed');
    }
    if (b.__c.freed) {
      throw new CRuntimeError('double-free', '同じ領域を 2 回 free しようとしました（二重解放）', ctx.loc, 'attempting double-free');
    }
    if (b.__c.allocKind) {   // C++：new で確保した領域は delete で（ADR-009 の追記 5a）
      throw new CRuntimeError('bad-free', `${b.__c.allocKind} で確保した領域を free しようとしました（${b.__c.allocKind === 'new[]' ? 'delete[]' : 'delete'} で解放します）`, ctx.loc,
        `alloc-dealloc-mismatch (operator ${b.__c.allocKind} vs free)`);
    }
    b.__c.freed = true;
    noteHeapWrite();
    return undefined;
  },
  exit(args) { throw new ExitSignal(Number(num(args[0]))); },
  abs(args, ctx) {
    const v = num(args[0]);
    if (v === -2147483648) throw new CRuntimeError('overflow', 'abs(INT_MIN) は int に入りません', ctx.loc, 'negation of -2147483648 cannot be represented in type \'int\'');
    return Math.abs(v);
  },
  labs(args) { const v = toBig(args[0]); return v < 0n ? -v : v; },
  rand(args, ctx) { return ctx.rt.rand.next(); },
  srand(args, ctx) { ctx.rt.rand.seed(Number(num(args[0]))); return undefined; },
  atoi(args, ctx) {
    const s = decodeBytes(readCString(args[0], ctx.loc));
    const m = s.match(/^\s*([+-]?\d+)/);
    return m ? Number(BigInt.asIntN(32, BigInt(m[1]))) : 0;
  },
  atof(args, ctx) {
    const s = decodeBytes(readCString(args[0], ctx.loc));
    const m = s.match(/^\s*([+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|inf(?:inity)?|nan))/i);
    return m ? Number(m[1].replace(/^([+-]?)inf(inity)?$/i, '$1Infinity').replace(/^[+-]?nan$/i, 'NaN')) : 0;
  },
  strchr(args, ctx) {
    const codes = readCString(args[0], ctx.loc);
    const c = Number(BigInt.asUintN(8, toBig(args[1])));
    const i = c === 0 ? codes.length : codes.findIndex(b => (b & 0xff) === c);
    return i < 0 ? null : makePtr(args[0].base, args[0].offset + i, T.char);
  },
  strrchr(args, ctx) {
    const codes = readCString(args[0], ctx.loc);
    const c = Number(BigInt.asUintN(8, toBig(args[1])));
    const i = c === 0 ? codes.length : codes.findLastIndex(b => (b & 0xff) === c);
    return i < 0 ? null : makePtr(args[0].base, args[0].offset + i, T.char);
  },
  strstr(args, ctx) {
    const hay = readCString(args[0], ctx.loc), needle = readCString(args[1], ctx.loc);
    for (let i = 0; i + needle.length <= hay.length; i++) {
      if (needle.every((b, k) => hay[i + k] === b)) return makePtr(args[0].base, args[0].offset + i, T.char);
    }
    return null;
  },
  strlen(args, ctx) { return BigInt(readCString(args[0], ctx.loc).length); },
  strcpy(args, ctx) { writeBytes(ctx, args[0], [...readCString(args[1], ctx.loc), 0]); return args[0]; },
  strncpy(args, ctx) {
    const n = Number(args[2]);
    const s = readCString(args[1], ctx.loc, n);
    while (s.length < n) s.push(0);
    writeBytes(ctx, args[0], s);
    return args[0];
  },
  strcat(args, ctx) {
    const d = readCString(args[0], ctx.loc);
    writeBytes(ctx, makePtr(args[0].base, args[0].offset + d.length, T.char), [...readCString(args[1], ctx.loc), 0]);
    return args[0];
  },
  strcmp(args, ctx) { return Math.sign(cmpBytes(readCString(args[0], ctx.loc), readCString(args[1], ctx.loc))); },
  strncmp(args, ctx) { return Math.sign(cmpBytes(readCString(args[0], ctx.loc, Number(args[2])), readCString(args[1], ctx.loc, Number(args[2])), Number(args[2]))); },
  memset(args, ctx) {
    const b = Number(BigInt.asUintN(8, toBig(args[1])));
    for (const { type, ref } of scalarRange(args[0], Number(args[2]), ctx.loc, { writing: true, fn: 'memset' })) {
      const v = repeatedByte(b, type);
      if (v === undefined || v === null) {
        throw new CRuntimeError('unsupported', `memset で ${typeName(type)} の場所に 0 以外のバイト（${b}）を入れることは、まだ対応していません（0 で埋めるのは使えます）`, ctx.loc,
          `memset of a non-zero byte into an object of type '${typeName(type)}' is not supported`);
      }
      ref.set(v);
    }
    return args[0];
  },
  memcpy(args, ctx) { return copyRange(args, ctx, 'memcpy'); },
  memmove(args, ctx) { return copyRange(args, ctx, 'memmove'); },
  sqrt: (a) => Math.sqrt(a[0]),
  // C の pow は、底が 1 なら指数が何でも（NaN でも）1、底が -1 で指数が ±無限大でも 1。JS の Math.pow はどちらも NaN（XR-083）
  pow: (a) => (a[0] === 1 || (a[0] === -1 && Math.abs(a[1]) === Infinity) ? 1 : Math.pow(a[0], a[1])),
  fabs: (a) => Math.abs(a[0]),
  floor: (a) => Math.floor(a[0]),
  ceil: (a) => Math.ceil(a[0]),
  round: (a) => (a[0] < 0 ? -Math.round(-a[0]) : Math.round(a[0])),
  fmod: (a) => a[0] % a[1],
  sin: (a) => Math.sin(a[0]),
  cos: (a) => Math.cos(a[0]),
  tan: (a) => Math.tan(a[0]),
  atan2: (a) => Math.atan2(a[0], a[1]),
  exp: (a) => Math.exp(a[0]),
  log: (a) => Math.log(a[0]),
  log10: (a) => Math.log10(a[0]),
  asin: (a) => Math.asin(a[0]),
  acos: (a) => Math.acos(a[0]),
  atan: (a) => Math.atan(a[0]),
  sinh: (a) => Math.sinh(a[0]),
  cosh: (a) => Math.cosh(a[0]),
  tanh: (a) => Math.tanh(a[0]),
  log2: (a) => Math.log2(a[0]),
  cbrt: (a) => Math.cbrt(a[0]),
  trunc: (a) => Math.trunc(a[0]),
  hypot: (a) => Math.hypot(a[0], a[1]),
  // fmin・fmax は、片方が NaN ならもう片方を返す（Math.min は NaN）
  fmin: (a) => (Number.isNaN(a[0]) ? a[1] : Number.isNaN(a[1]) ? a[0] : Math.min(a[0], a[1])),
  fmax: (a) => (Number.isNaN(a[0]) ? a[1] : Number.isNaN(a[1]) ? a[0] : Math.max(a[0], a[1])),
  toupper: (a) => { const c = num(a[0]); return c >= 97 && c <= 122 ? c - 32 : c; },
  tolower: (a) => { const c = num(a[0]); return c >= 65 && c <= 90 ? c + 32 : c; },
  isdigit: (a) => { const c = num(a[0]); return c >= 48 && c <= 57 ? 2048 : 0; },
  isalpha: (a) => { const c = num(a[0]); return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 1024 : 0; },
  isspace: (a) => (isSpaceCode(num(a[0])) ? 8192 : 0),
  isupper: (a) => { const c = num(a[0]); return c >= 65 && c <= 90 ? 256 : 0; },
  islower: (a) => { const c = num(a[0]); return c >= 97 && c <= 122 ? 512 : 0; },
  isalnum: (a) => { const c = num(a[0]); return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 8 : 0; },
  time: () => 1_700_000_000n,   // 実行のたびに同じ値（本物と比べない）
};

