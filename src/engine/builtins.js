/**
 * builtins.js — C の標準ライブラリ（入門で使うもの）
 *
 * BUILTIN_SIGS は関数の型（静的な検査が使う）と、宣言しているヘッダー。実装 BUILTINS は評価器から
 * (args, ctx) で呼ばれる。args は引数の値（memory.js の値の持ち方。引数の型に変換済み）、
 * ctx は { rt, loc, node, argTypes, load, store }。
 */
import { T, ptr, isPointer, isFloating, isInteger, isWide, isCharType, typeName, sameType } from './types.js';
import { CChar, UNINIT, makePtr, makeStorage, readCString, decodeBytes, ptrAddr, isPtr, isVarRef, copyAggregate, scalarRange, rangesOverlap, repeatedByte } from './memory.js';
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
  malloc: sig('stdlib.h', vptr, [T.ulong]),
  calloc: sig('stdlib.h', vptr, [T.ulong, T.ulong]),
  realloc: sig('stdlib.h', vptr, [vptr, T.ulong]),
  free: sig('stdlib.h', T.void, [vptr]),
  exit: sig('stdlib.h', T.void, [T.int]),
  abs: sig('stdlib.h', T.int, [T.int]),
  labs: sig('stdlib.h', T.long, [T.long]),
  rand: sig('stdlib.h', T.int, []),
  srand: sig('stdlib.h', T.void, [T.uint]),
  atoi: sig('stdlib.h', T.int, [cstr]),
  strlen: sig('string.h', T.ulong, [cstr]),
  strcpy: sig('string.h', cstr, [cstr, cstr]),
  strncpy: sig('string.h', cstr, [cstr, cstr, T.ulong]),
  strcat: sig('string.h', cstr, [cstr, cstr]),
  strcmp: sig('string.h', T.int, [cstr, cstr]),
  strncmp: sig('string.h', T.int, [cstr, cstr, T.ulong]),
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
  toupper: sig('ctype.h', T.int, [T.int]),
  tolower: sig('ctype.h', T.int, [T.int]),
  isdigit: sig('ctype.h', T.int, [T.int]),
  isalpha: sig('ctype.h', T.int, [T.int]),
  isspace: sig('ctype.h', T.int, [T.int]),
  isupper: sig('ctype.h', T.int, [T.int]),
  islower: sig('ctype.h', T.int, [T.int]),
  time: sig('time.h', T.long, [vptr]),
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
        let codes = readCString(v, loc);
        if (prec !== null) codes = codes.slice(0, prec);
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
    let len = '';
    while (/[hlL]/.test(ch())) len += ch(), j++;
    const conv = ch();
    i = j;
    if (conv === '%') { inp.skipSpace(); if (inp.peek() === 37) { inp.get(); continue; } return assigned; }
    if (conv !== 'c') inp.skipSpace();
    if (inp.peek() === -1) return assigned === 0 ? -1 : assigned;
    if (conv === 'd' || conv === 'i' || conv === 'u') {
      let s = '';
      if (inp.peek() === 43 || inp.peek() === 45) s += String.fromCharCode(inp.get());
      while (inp.peek() >= 48 && inp.peek() <= 57) s += String.fromCharCode(inp.get());
      if (!/[0-9]/.test(s)) return assigned;
      storeTo(BigInt.asIntN(64, BigInt(s)), T.long);
    } else if (conv === 'f' || conv === 'e' || conv === 'g' || conv === 'l') {
      let s = '';
      while (/[0-9.eE+-]/.test(String.fromCharCode(inp.peek())) && inp.peek() !== -1) s += String.fromCharCode(inp.get());
      const v = Number(s);
      if (s === '' || Number.isNaN(v)) return assigned;
      storeTo(v, T.double);
    } else if (conv === 'c') {
      storeTo(inp.get(), T.int);
    } else if (conv === 's') {
      const codes = [];
      while (inp.peek() !== -1 && !isSpaceCode(inp.peek())) codes.push(inp.get());
      const p = ptrs[ai++];
      [...codes, 0].forEach((b, k) => ctx.store(makePtr(p.base, p.offset + k, T.char), T.char, new CChar((b << 24) >> 24)));
      assigned++;
    } else {
      throw new CRuntimeError('other', `scanf の書式 %${conv} はまだ対応していません`, ctx.loc, `unsupported conversion '%${conv}'`);
    }
  }
  return assigned;
}

// ── 文字列の関数 ───────────────────────────────────────────────────────────────

function writeBytes(ctx, p, codes) {
  codes.forEach((b, k) => ctx.store(makePtr(p.base, p.offset + k, T.char), T.char, new CChar((b << 24) >> 24)));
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
    throw new CRuntimeError('other', `${fn} で、型の違う場所どうしを写すことは、まだ対応していません（同じ型の配列・構造体どうしは写せます）`, ctx.loc,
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
  if (n > 1 << 24) throw new CRuntimeError('other', `確保する大きさ（${n} バイト）が大きすぎます`, ctx.loc, 'requested allocation size exceeds maximum supported size');
  const count = Math.floor(n / elem.size);
  const type = elem.kind === 'struct' && count === 1 ? elem : { kind: 'array', of: elem, length: count, size: count * elem.size, align: elem.align };
  const meta = rt.alloc.meta(type, 'heap', null);
  meta.bytes = n;
  const block = makeStorage(type, fill, meta);
  rt.alloc.heapBlocks.push(block);
  return makePtr(block, 0, elem);
}

export const BUILTINS = {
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
    b.__c.freed = true;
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
  strlen(args, ctx) { return BigInt(readCString(args[0], ctx.loc).length); },
  strcpy(args, ctx) { writeBytes(ctx, args[0], [...readCString(args[1], ctx.loc), 0]); return args[0]; },
  strncpy(args, ctx) {
    const n = Number(args[2]);
    const s = readCString(args[1], ctx.loc).slice(0, n);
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
  strncmp(args, ctx) { return Math.sign(cmpBytes(readCString(args[0], ctx.loc), readCString(args[1], ctx.loc), Number(args[2]))); },
  memset(args, ctx) {
    const b = Number(BigInt.asUintN(8, toBig(args[1])));
    for (const { type, ref } of scalarRange(args[0], Number(args[2]), ctx.loc, { writing: true, fn: 'memset' })) {
      const v = repeatedByte(b, type);
      if (v === undefined || v === null) {
        throw new CRuntimeError('other', `memset で ${typeName(type)} の場所に 0 以外のバイト（${b}）を入れることは、まだ対応していません（0 で埋めるのは使えます）`, ctx.loc,
          `memset of a non-zero byte into an object of type '${typeName(type)}' is not supported`);
      }
      ref.set(v);
    }
    return args[0];
  },
  memcpy(args, ctx) { return copyRange(args, ctx, 'memcpy'); },
  memmove(args, ctx) { return copyRange(args, ctx, 'memmove'); },
  sqrt: (a) => Math.sqrt(a[0]),
  pow: (a) => Math.pow(a[0], a[1]),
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
  toupper: (a) => { const c = num(a[0]); return c >= 97 && c <= 122 ? c - 32 : c; },
  tolower: (a) => { const c = num(a[0]); return c >= 65 && c <= 90 ? c + 32 : c; },
  isdigit: (a) => { const c = num(a[0]); return c >= 48 && c <= 57 ? 2048 : 0; },
  isalpha: (a) => { const c = num(a[0]); return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ? 1024 : 0; },
  isspace: (a) => (isSpaceCode(num(a[0])) ? 8192 : 0),
  isupper: (a) => { const c = num(a[0]); return c >= 65 && c <= 90 ? 256 : 0; },
  islower: (a) => { const c = num(a[0]); return c >= 97 && c <= 122 ? 512 : 0; },
  time: () => 1_700_000_000n,   // 実行のたびに同じ値（本物と比べない）
};

