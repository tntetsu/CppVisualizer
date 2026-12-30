/**
 * later-syntax.js — 本物の C・C++ にはあるが、まだ対応していない構文を、構文エラーの説明の代わりに知らせる（ADR-053）。
 *
 * 解析器は、知らない構文に当たると「；がありません」「型の指定が正しくありません」のように、書いた人の誤りとして止まる。
 * 止まったあとで、止まった行までのソースにこの表の構文があれば、それを「まだ対応していません」と知らせる。
 * 表に入れるのは、どこに書いてもまだ使えない構文だけ（使えることのある構文を入れると、本当の誤りを隠す）。
 * 止まった行より後ろにあるものは見ない（先にある本当の誤りを隠さない）。
 */
import { CUnsupportedError } from './errors.js';
import { tokenize } from './lexer.js';

const word = (...ws) => { const s = new Set(ws); return (t) => t[0].t === 'id' && s.has(t[0].v); };
/** 字句の並び（文字列は同じ字句、正規表現は合う字句） */
const seq = (...ps) => (t) => ps.every((p, i) => t[i] && (typeof p === 'string' ? t[i].v === p : p.test(t[i].v)));
const ID = /^[A-Za-z_]\w*$/;
const TYPE = /^(int|char|double|float|long|short|unsigned)$/;

/** 古い書き方（K&R）の関数の定義：int f(a, b) int a; int b; { … } */
function oldStyle(t) {
  if (!ID.test(t[0].v) || t[1]?.v !== '(') return false;
  let i = 2;
  for (;; i += 2) {
    if (!ID.test(t[i]?.v ?? '') || TYPE.test(t[i].v)) return false;
    if (t[i + 1]?.v === ')') { i += 2; break; }
    if (t[i + 1]?.v !== ',') return false;
  }
  if (!TYPE.test(t[i]?.v ?? '')) return false;
  while (i < t.length && !['{', '(', ')', '='].includes(t[i].v)) i++;
  return t[i]?.v === '{' && t[i - 1].v === ';';
}

/** [合うか, 日本語, 英語]。英語が s で終わると are になる（CUnsupportedError） */
const BOTH = [
  [(t) => t[0].t === 'id' && /^(L|u|U|u8|R|LR|uR|UR|u8R)$/.test(t[0].v) && ['str', 'chr'].includes(t[1]?.t) && t[1].from === t[0].to,
    (t) => `${t[0].v} を前に付けた文字列・文字（${t[0].v}${t[1].v.slice(0, 12)}）`, (t) => `the literal prefix '${t[0].v}'`],
  [word('__attribute__', '__attribute', '__declspec'), '属性（__attribute__）', '__attribute__'],
  [word('__typeof__', '__typeof'), '__typeof__', '__typeof__'],
  [word('asm', '__asm__', '__asm'), 'アセンブリ言語の文（asm）', 'asm statements'],
  [word('__func__', '__FUNCTION__', '__PRETTY_FUNCTION__', '__FILE__', '__LINE__', '__DATE__', '__TIME__', '__STDC_VERSION__', '__cplusplus', '__COUNTER__'), (t) => `決まった名前 ${t[0].v}`, (t) => `the predefined name '${t[0].v}'`],
  [word('__int128', '__extension__', '__restrict', '__inline__', '__inline'), (t) => t[0].v, (t) => `'${t[0].v}'`],
  // f({1, 2})・v({1})（初期化の { }）は別のもの
  [(t) => seq('(', '{')(t) && !(t.prev && (t.prev.t === 'id' || [')', ']', '>', '>>'].includes(t.prev.v))), '文を式にする書き方（({ … })。gcc の拡張）', 'statement expressions'],
  [seq('?', ':'), '真ん中を省いた条件演算子（a ?: b。gcc の拡張）', "the ?: operator without a middle operand"],
  [seq('case', /./, '...'), '範囲の case（case 1 ... 5:。gcc の拡張）', 'case ranges'],
  [seq('&&', ID, ';'), 'ラベルのアドレス（&&ラベル。gcc の拡張）', 'label addresses'],
];
const C_ONLY = [
  [word('_Generic'), '_Generic（型で式を選ぶ書き方）', '_Generic'],
  [word('_Static_assert', 'static_assert'), 'コンパイルのときの確認（_Static_assert）', 'static assertions'],
  [word('_Alignof', '_Alignas', 'alignof', 'alignas'), (t) => `${t[0].v}（置く位置の揃え）`, (t) => `'${t[0].v}'`],
  [word('_Thread_local', 'thread_local'), 'スレッドごとの変数（_Thread_local）', 'thread-local variables'],
  [word('_Complex', '_Imaginary'), '複素数（_Complex）', 'complex numbers'],
  [word('_Noreturn', 'noreturn'), '_Noreturn（戻らない関数の印）', '_Noreturn'],
  [oldStyle, '古い書き方の関数の定義（引数の型を ( ) の後ろに書く形）', 'old-style function definitions'],
];
const ALT = ['and', 'or', 'not', 'xor', 'bitand', 'bitor', 'compl', 'and_eq', 'or_eq', 'xor_eq', 'not_eq'];
const SIGN = { and: '&&', or: '||', not: '!', xor: '^', bitand: '&', bitor: '|', compl: '~', and_eq: '&=', or_eq: '|=', xor_eq: '^=', not_eq: '!=' };
const CPP_ONLY = [
  [seq('[', '['), (t) => `属性（[[${t[2]?.v ?? ''}]]）`, 'attributes'],
  [word('static_assert'), 'コンパイルのときの確認（static_assert）', 'static assertions'],
  [word('const_cast', 'dynamic_cast', 'reinterpret_cast'), (t) => t[0].v, (t) => `'${t[0].v}'`],
  [word('typeid'), 'typeid', "'typeid'"],
  [word('alignof', 'alignas'), (t) => `${t[0].v}（置く位置の揃え）`, (t) => `'${t[0].v}'`],
  [word('thread_local'), 'スレッドごとの変数（thread_local）', 'thread-local variables'],
  [word('char8_t', 'char16_t', 'char32_t', 'wchar_t'), (t) => `文字の型 ${t[0].v}`, (t) => `the character type '${t[0].v}'`],
  [word('co_await', 'co_yield', 'co_return'), 'コルーチン', 'coroutines'],
  [word(...ALT), (t) => `演算子の別の書き方 ${t[0].v}（${SIGN[t[0].v]} と書きます）`, (t) => `the alternative operator '${t[0].v}'`],
  [seq('if', 'constexpr'), 'if constexpr', "'if constexpr'"],
  [seq('enum', ID, ':'), 'もとの型を決めた列挙型（enum E : int）', 'a fixed underlying type for an enumeration'],
  [seq('=', 'default'), '= default（決まった形の関数を作らせる書き方）', "'= default'"],
  [seq('=', 'delete', ';'), '= delete（使えない関数にする書き方）', "'= delete'"],
  [seq('explicit', 'operator'), 'explicit の型変換の演算子', 'explicit conversion operators'],
  [seq('operator', /^"/), '自分で作るリテラルの後ろの名前（operator""）', 'user-defined literals'],
  [seq('extern', /^"/), 'extern "C"', 'extern "C"'],
  [seq('typename', ID, '::'), (t) => `型パラメータの中の型（typename ${t[1].v}::…）`, 'dependent type names'],
  [seq('typename', 'std', '::'), 'typename を付けた標準の型', "'typename' before a library type"],
  [seq('noexcept', '('), '条件付きの noexcept（noexcept(…)）', "'noexcept' with a condition"],
];

/** エラー error の行までに、まだ対応していない構文があれば、そのエラー（なければ null）。lineOf：位置 → { line, column } */
export function laterSyntaxError(source, lang, error, lineOf, sameLine = false) {
  if (error.unsupported || !error.line) return null;
  let toks;
  try { toks = tokenize(source.replace(/^[ \t]*#(?:[^\\\n]|\\[^])*/gm, s => s.replace(/[^\n]/g, ' '))); } catch { return null; }
  // 「X の前に ; がない」：X が次の行にあれば、本当に ; を忘れている。同じ行なら、X がまだ読めない構文かもしれない（a and b）
  const before = /'?;' before (?:'([^']+)'|(numeric|string|character) constant)/.exec(error.gcc ?? '');
  const reached = (loc) => loc.line > error.line || (loc.line === error.line && loc.column >= error.column);
  let stop = toks.length;
  if (before) {
    const j = toks.findIndex(t => (before[1] ? t.v === before[1] : t.t !== 'id' && t.t !== 'op') && reached(lineOf(t.from)));
    if (j > 0) stop = lineOf(toks[j].from).line > lineOf(toks[j - 1].from).line ? j : j + 1;
  }
  const table = [...BOTH, ...(lang === 'cpp' ? CPP_ONLY : C_ONLY)];
  for (let i = 0; i < stop; i++) {
    const loc = lineOf(toks[i].from);
    if (loc.line > error.line) return null;
    if (sameLine && loc.line < error.line) continue;   // 静的な検査まで進めたのなら、前の行は読めている
    const t = Object.assign(toks.slice(i, i + 60), { prev: toks[i - 1] });
    const hit = table.find(([match]) => match(t));
    if (!hit) continue;
    const say = (x) => (typeof x === 'function' ? x(t) : x);
    return new CUnsupportedError(say(hit[1]), loc, say(hit[2]));
  }
  return null;
}
