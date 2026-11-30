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

/** ストリームの値（実行のたびに作る。ビューでは名前で書く） */
export function createStreams() {
  const mk = (name, dir) => ({ __type__: 'CStream', name, dir, fail: false, eof: false });
  return { cout: mk('cout', 'out'), cerr: mk('cerr', 'out'), cin: mk('cin', 'in'), endl: { __type__: 'CManip', name: 'endl' } };
}
export const isStreamValue = (v) => v?.__type__ === 'CStream';

const enc = (s) => [...new TextEncoder().encode(s)];

/** 値 v（型 t）を出力するバイト列 */
export function streamBytes(v, t, loc) {
  if (v?.__type__ === 'CManip') return v.name === 'endl' ? [10] : [];
  if (isCppString(v)) return v.bytes;   // std::string（ADR-009 の追記 5a）
  if (t === T.bool) return enc(v === true || v === 1 || v === 1n ? '1' : '0');
  if (isCharType(t)) return [(v instanceof CChar ? v.code : Number(v)) & 0xff];
  if (isInteger(t)) return enc(String(v));
  if (isFloating(t)) return formatPrintf(enc('%g'), [Number(v)], [T.double], loc);
  if (isPointer(t)) {
    if (isCharType(t.to) && v !== null) return readCString(v, loc);
    return v === null ? enc('0') : formatPrintf(enc('%p'), [v], [t], loc);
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
