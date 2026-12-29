/**
 * iostream.js — C++ の入出力のストリーム（cout・cin・cerr・endl。ADR-009）
 *
 * 出力の書き方は g++（libstdc++）と同じ：整数は 10 進、double・float は既定の %g（有効数字 6 桁）、bool は 1・0、
 * char は文字、char * は文字列（\0 まで）、ほかのポインタはアドレス（%p と同じ見せかけの値）。
 * 入力は、空白を飛ばして型に合わせて読む。数として読めない文字があればストリームを失敗の状態にし、数の変数には 0 を入れる（C++11）。
 * 空白を飛ばした所で入力が終わったときは、失敗の状態にするが変数は変えない（libstdc++ と同じ）。
 * 失敗の状態のストリームからは、もう読まない（変数は変えない）。
 */
import { T, isCharType, isInteger, isFloating, isPointer, isArray } from './types.js';
import { CChar, readCString, isCppString } from './memory.js';
import { formatPrintf } from './builtins.js';

/** 書式の状態（ADR-052）。ストリームごとに 1 つ。width は次の 1 回の出力だけに効き、ほかは変えるまで続く */
const defaultFormat = () => ({ width: 0, fill: 32, precision: 6, float: 'default', adjust: 'right', base: 10, boolalpha: false, showpoint: false, showpos: false, showbase: false, uppercase: false });

/** ストリームの値に、書式の状態を付ける（列挙しない：記録の写し・値の JSON には出さない） */
function withFormat(v) {
  Object.defineProperty(v, 'fmt', { value: defaultFormat(), enumerable: false });
  return v;
}

/** ストリームの値（実行のたびに作る。ビューでは名前で書く） */
export function createStreams() {
  const mk = (name, dir) => withFormat({ __type__: 'CStream', name, dir, fail: false, eof: false });
  return { cout: mk('cout', 'out'), cerr: mk('cerr', 'out'), cin: mk('cin', 'in'), endl: { __type__: 'CManip', name: 'endl' } };
}
export const isStreamValue = (v) => v?.__type__ === 'CStream';

/**
 * 文字列のストリームの値（<sstream>。ADR-052）：{ __type__: 'CStream', name, dir, fail, eof, bytes, pos }。
 * bytes は中身、pos は次に読む位置（読めない ostringstream は null）。画面は中身の文字列と読む位置の印を見せる。
 * 書く位置（wpos）は列挙しない（文字列を渡して作ったとき・str(s) のあとは先頭。libstdc++ と同じ）
 */
export function makeStringStream(type, name = null) {
  const v = withFormat({ __type__: 'CStream', name, dir: type.dir, fail: false, eof: false, bytes: [], pos: type.dir === 'out' ? null : 0 });
  Object.defineProperty(v, 'wpos', { value: 0, enumerable: false, writable: true });
  return v;
}
export const isStringStreamValue = (v) => v?.__type__ === 'CStream' && Array.isArray(v.bytes);

/** 文字列のストリームの中身を入れ替える（作るとき・str(s)）：読む位置・書く位置は先頭 */
export function setStreamText(s, bytes) {
  s.bytes = [...bytes];
  if (s.pos !== null) s.pos = 0;
  s.wpos = 0;
}

/** 文字列のストリームに書く（書く位置から上書きし、足りなければ伸ばす） */
export function writeStringStream(s, bytes) {
  for (const b of bytes) s.bytes[s.wpos++] = b;
}

/**
 * 読む元（cin の入力か、文字列のストリームの中身）。peek が終わりに着いたら hitEnd（eof の印を立てる。libstdc++ と同じ：
 * 数・単語の途中で終わりに着いても、読めていれば失敗ではない）
 */
export function readerOf(s, input) {
  const r = { hitEnd: false };
  if (isStringStreamValue(s)) {
    r.peek = () => { if (s.pos < s.bytes.length) return s.bytes[s.pos]; r.hitEnd = true; return -1; };
    r.get = () => { if (s.pos < s.bytes.length) return s.bytes[s.pos++]; r.hitEnd = true; return -1; };
  } else {
    r.peek = () => { const c = input.peek(); if (c === -1) r.hitEnd = true; return c; };
    r.get = () => { const c = input.get(); if (c === -1) r.hitEnd = true; return c; };
  }
  return r;
}

const enc = (s) => [...new TextEncoder().encode(s)];

/** 書式の操作子の値（setw(8)・fixed。ADR-052）。name は画面が見せる書き方。op・arg は列挙しない */
export function makeManip(op, arg = null, text = null) {
  const v = { __type__: 'CManip', name: text ?? op };
  Object.defineProperty(v, 'op', { value: op, enumerable: false });
  Object.defineProperty(v, 'arg', { value: arg, enumerable: false });
  return v;
}

/** 引数のない操作子（<iostream> だけで使える。ADR-052）→ 書式の状態の書き換え */
export const FLAG_MANIPS = {
  fixed: { float: 'fixed' }, scientific: { float: 'scientific' }, defaultfloat: { float: 'default' },
  left: { adjust: 'left' }, right: { adjust: 'right' }, internal: { adjust: 'internal' },
  hex: { base: 16 }, dec: { base: 10 }, oct: { base: 8 },
  boolalpha: { boolalpha: true }, noboolalpha: { boolalpha: false },
  showpoint: { showpoint: true }, noshowpoint: { showpoint: false },
  showpos: { showpos: true }, noshowpos: { showpos: false },
  showbase: { showbase: true }, noshowbase: { showbase: false },
  uppercase: { uppercase: true }, nouppercase: { uppercase: false },
  flush: {},
};

/** 操作子をストリームの書式の状態に当てる（endl・flush は状態を変えない） */
export function applyManip(s, m) {
  const f = s.fmt;
  if (m.op === 'setw') f.width = Math.max(0, m.arg);   // 負の幅は、幅なしと同じ
  else if (m.op === 'setfill') f.fill = m.arg & 0xff;
  else if (m.op === 'setprecision') f.precision = m.arg;
  else if (FLAG_MANIPS[m.op]) Object.assign(f, FLAG_MANIPS[m.op]);
}

/** 幅に合わせて埋める。body の先頭 lead バイト（符号・0x）は、internal のとき埋める文字の前に残す */
function padded(body, f, lead = 0) {
  const n = f.width - body.length;
  f.width = 0;   // 幅は 1 回だけ
  if (n <= 0) return body;
  const fill = Array(n).fill(f.fill);
  if (f.adjust === 'left') return [...body, ...fill];
  if (f.adjust === 'internal' && lead) return [...body.slice(0, lead), ...fill, ...body.slice(lead)];
  return [...fill, ...body];
}

/** 値 v（型 t）を出力するバイト列。f はストリームの書式の状態（幅を使ったら 0 に戻す。ADR-052） */
export function streamBytes(v, t, loc, f = defaultFormat()) {
  if (v?.__type__ === 'CManip') return v.name === 'endl' ? [10] : [];
  if (isCppString(v)) return padded(v.bytes, f);   // std::string（ADR-009 の追記 5a）
  if (t === T.bool && f.boolalpha) return padded(enc(v === true || v === 1 || v === 1n ? 'true' : 'false'), f);
  if (isCharType(t)) return padded([(v instanceof CChar ? v.code : Number(v)) & 0xff], f);
  if (isInteger(t)) {
    // bool は 1・0（整数と同じ書き方）。16 進・8 進は、同じ大きさの符号なしの数として書く（符号は付けない）
    let n = t === T.bool ? (v === true || v === 1 || v === 1n ? 1n : 0n) : BigInt(v);
    if (f.base === 10) {
      const sign = n < 0n ? '-' : f.showpos && (t.signed || t === T.bool) ? '+' : '';
      return padded(enc(sign + (n < 0n ? -n : n).toString()), f, sign.length);
    }
    n = BigInt.asUintN(t.size * 8, n);
    let digits = n.toString(f.base);
    let prefix = f.showbase && n !== 0n ? (f.base === 16 ? '0x' : '0') : '';
    if (f.uppercase) { digits = digits.toUpperCase(); prefix = prefix.toUpperCase(); }
    return padded(enc(prefix + digits), f, f.base === 16 ? prefix.length : 0);
  }
  if (isFloating(t)) {
    // libstdc++ と同じく printf の書式に直す：fixed は %f、scientific は %e、どちらでもなければ %g。精度はいつも付ける（負は 6）
    const conv = { fixed: 'f', scientific: 'e', default: 'g' }[f.float];
    const spec = `%${f.showpos ? '+' : ''}${f.showpoint ? '#' : ''}.${f.precision < 0 ? 6 : f.precision}${f.uppercase ? conv.toUpperCase() : conv}`;
    const body = formatPrintf(enc(spec), [Number(v)], [T.double], loc);
    return padded(body, f, body[0] === 45 || body[0] === 43 ? 1 : 0);
  }
  if (isPointer(t)) {
    if (isCharType(t.to) && v !== null) return padded(readCString(v, loc), f);
    return padded(v === null ? enc('0') : formatPrintf(enc('%p'), [v], [t], loc), f);
  }
  return enc(String(v));
}

/**
 * 入力から、型 t の値を 1 つ読む。{ ok, value } を返す（ok が false なら失敗。value は入れる値か undefined）
 * @param {import('./builtins.js').InputBuffer} inp
 * @param {object} t 読む先の型（char の配列は配列の型）
 */
export function streamRead(inp, t) {
  const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);
  while (isSpace(inp.peek())) inp.get();
  // 空白を飛ばした所で入力が終わり：数を読む所まで行かない（libstdc++ の sentry）。変数は変えない
  if (inp.peek() === -1) return { ok: false, eof: true };
  const ch = () => String.fromCharCode(inp.peek());
  if ((isArray(t) && isCharType(t.of)) || t === T.string) {
    const codes = [];
    while (inp.peek() !== -1 && !isSpace(inp.peek())) codes.push(inp.get());
    return { ok: true, codes };
  }
  if (isCharType(t)) return { ok: true, value: new CChar((inp.get() << 24) >> 24) };
  if (t === T.bool) {   // cin >> b（boolalpha なし）：0 は false、1 は true。ほかの数は true を入れて失敗（libstdc++。ADR-052）
    let s = '';
    if (/[+-]/.test(ch())) s += String.fromCharCode(inp.get());
    while (inp.peek() !== -1 && /[0-9]/.test(ch())) s += String.fromCharCode(inp.get());
    if (!/[0-9]/.test(s)) return { ok: false, value: 0 };
    const n = BigInt(s);
    return { ok: n === 0n || n === 1n, value: n === 0n ? 0 : 1 };
  }
  if (isInteger(t) && t !== T.bool) {
    let s = '';
    if (/[+-]/.test(ch())) s += String.fromCharCode(inp.get());
    while (/[0-9]/.test(ch()) && inp.peek() !== -1) s += String.fromCharCode(inp.get());
    if (!/[0-9]/.test(s)) return { ok: false, value: zero(t) };
    const n = BigInt(s);
    return { ok: true, value: t.size === 8 ? BigInt.asIntN(64, n) : Number(n) };
  }
  if (isFloating(t)) {
    let s = '';
    const take = (re) => { if (inp.peek() !== -1 && re.test(ch())) { s += String.fromCharCode(inp.get()); return true; } return false; };
    take(/[+-]/);
    while (take(/[0-9]/));
    if (take(/\./)) while (take(/[0-9]/));
    if (!/[0-9]/.test(s)) return { ok: false, value: zero(t) };
    if (take(/[eE]/)) { take(/[+-]/); while (take(/[0-9]/)); }
    return { ok: true, value: Number(s) };
  }
  return { ok: false };
}
/** to_string(double) の書き方（%f。std::to_string と同じ） */
export function streamBytesF(v, loc) {
  return formatPrintf(enc('%f'), [Number(v)], [T.double], loc);
}

const zero = (t) => (isFloating(t) ? 0 : t.size === 8 ? 0n : 0);
