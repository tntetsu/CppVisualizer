/**
 * show.js — 値の C の書き方（'a'・&a[2]）。画面の言語プロファイル（src/lang/c.js）とライブラリ（src/lib/）の両方が使う。
 * src/lang/ は画面の部品（エディタ・BigInt.prototype の書き換え）を読み込むので、ライブラリはそこから読み込まない（ADR-028 決定 8）
 */
import { pointee, staleRegion } from './memory.js';

/** char の書き方（'a'・'\0'・'\n'） */
export function charLiteral(code) {
  const esc = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 39: "\\'", 92: '\\\\' };
  if (esc[code] !== undefined) return `'${esc[code]}'`;
  const c = code & 0xff;
  if (c >= 32 && c < 127) return `'${String.fromCharCode(c)}'`;
  return `'\\x${c.toString(16).padStart(2, '0')}'`;
}

/** 使えなくなったイテレーター・ポインタ・参照の書き方（指していた所はもうないので、矢印を引かず、場所も書かない。ADR-050） */
export const INVALID = '(invalid)';

/**
 * ポインタの書き方（変数・式のビュー）：指す先を C の式で書く（&x・&a[2]・&s.x・&a[1][0]）。名前のない箱（malloc の領域・
 * 文字列リテラル）は、箱の中の位置だけを書く（→・→[2]・→.next）。メモリ・オブジェクトのビューは矢印で見せる（pointer）
 */
export function pointerText(p) {
  const h = staleRegion(p);   // vector が領域を取り直す前に取ったポインタ（ADR-050）
  if (h) return h.swap ? `&${p.base.__c.name ?? ''}.?` : INVALID;
  const t = pointee(p);
  if (t.intAddr !== undefined) return `0x${t.intAddr.toString(16)}`;   // 数から作ったポインタ（(void *)(intptr_t)1。ADR-048 段階 3）
  if (t.target === null && t.variable === undefined) return `→${t.path}`;   // std::string の中の文字
  if (t.variable !== undefined) return `&${t.variable}${t.path}`;
  const name = p.base.__c.name;
  if (name) return t.path ? `&${name}${t.path}` : (p.base.__c.ctype.kind === 'array' ? name : `&${name}`);
  return `→${t.path}`;
}
