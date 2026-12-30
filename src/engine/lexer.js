/**
 * lexer.js — C の字句解析
 *
 * 使う所：
 * - 式の構文解析（parse.js の expr.js）。`@lezer/cpp` の式の木は C の演算子の優先順位と合わない所があるので
 *   （`*p = 1` を `*(p = 1)` と読むなど。docs/phase0-report.md 4 節）、式は字句から読み直す
 * - C で C++ のキーワード（`new`・`class` など）を変数名にしたプログラムを `@lezer/cpp` で読む前の置き換え（maskCppKeywords）
 *
 * トークン：{ t: 'id' | 'num' | 'str' | 'chr' | 'op', v: 元の文字列, from, to }（from・to はソースの中の位置）
 */

const OPS = [
  '<<=', '>>=', '...',
  '::', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '^=', '|=', '##',
  '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '#',
];

export class LexError extends Error {
  constructor(message, pos, english) {
    super(message);
    this.pos = pos;
    this.english = english;
    this.later = null;   // 誤りではなく、まだ対応していない書き方（{ ja, en }。XR-085）：parse.js が「まだ対応していません」で知らせる
  }
}

/** まだ対応していない字句（ASCII でない名前・\u のエスケープ。XR-085） */
function laterLex(ja, en, pos) {
  const e = new LexError(`${ja} はまだ対応していません`, pos, `${en} is not supported yet`);
  e.later = { ja, en };
  return e;
}

const isIdStart = (c) => /[A-Za-z_]/.test(c);
const isIdChar = (c) => /[A-Za-z0-9_]/.test(c);

/**
 * src の [from, to) を字句に分ける。コメントは読み飛ばす。
 * @returns {{t: string, v: string, from: number, to: number}[]}
 */
export function tokenize(src, from = 0, to = src.length) {
  const toks = [];
  let i = from;
  while (i < to) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < to && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 || e + 2 > to ? to : e + 2;
      continue;
    }
    const start = i;
    if (isIdStart(c)) {
      while (i < to && isIdChar(src[i])) i++;
      // 文字列・文字の接頭辞（L"…"・u8"…"）は対象外
      toks.push({ t: 'id', v: src.slice(start, i), from: start, to: i });
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      if (c === '0' && /[xX]/.test(src[i + 1] ?? '')) {
        i += 2;
        while (i < to && /[0-9a-fA-F.pP]/.test(src[i])) {
          if (/[pP]/.test(src[i]) && /[+-]/.test(src[i + 1] ?? '')) i++;
          i++;
        }
      } else if (c === '0' && /[bB]/.test(src[i + 1] ?? '') && /[01]/.test(src[i + 2] ?? '')) {   // 0b101（ADR-053）
        i += 2;
        while (i < to && /[01]/.test(src[i])) i++;
      } else {
        while (i < to && /[0-9.eE]/.test(src[i])) {
          if (/[eE]/.test(src[i]) && /[+-]/.test(src[i + 1] ?? '')) i++;
          i++;
        }
      }
      // 1'000'000（C++14 の桁の区切り。ADR-053）。C では読めない（式の解析器が知らせる）
      while (/[0-9a-fA-F]/.test(src[i - 1]) && src[i] === "'" && /^'[0-9a-fA-F]+(?!')/.test(src.slice(i, to))) {
        i++;
        while (i < to && /[0-9a-fA-F.]/.test(src[i])) i++;
      }
      while (i < to && /[uUlLfF]/.test(src[i])) i++;
      // 100ms・2s（C++ の chrono の時間のリテラル。ADR-048）：字句としては数に含め、使えるかは式の解析器が決める
      const ud = /^[0-9]+$/.test(src.slice(start, i)) ? src.slice(i, Math.min(to, i + 4)).match(/^(ms|us|ns|min|h|s)(?![A-Za-z0-9_])/) : null;
      if (ud) i += ud[1].length;
      else if (i < to && isIdChar(src[i])) {
        while (i < to && isIdChar(src[i])) i++;
        const text = src.slice(start, i);
        const suffix = text.replace(/^(0[xX][0-9a-fA-F]*|[0-9.]*([eE][+-]?[0-9]+)?)/, '');
        throw new LexError(`数の書き方が正しくありません（${text}）`, start,
          `invalid suffix "${suffix}" on ${/[.eE]/.test(text) && !/^0[xX]/.test(text) ? 'floating' : 'integer'} constant`);
      }
      toks.push({ t: 'num', v: src.slice(start, i), from: start, to: i });
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < to && src[i] !== c) {
        if (src[i] === '\n') break;
        if (src[i] === '\\') i++;
        i++;
      }
      if (src[i] !== c) {
        throw c === '"'
          ? new LexError('文字列の「"」が閉じていません', start, 'missing terminating " character')
          : new LexError("文字の「'」が閉じていません", start, "missing terminating ' character");
      }
      i++;
      toks.push({ t: c === '"' ? 'str' : 'chr', v: src.slice(start, i), from: start, to: i });
      continue;
    }
    const op = OPS.find(o => src.startsWith(o, i));
    // 名前に使える ASCII でない文字（int π・int 合計。gcc は UTF-8 の名前を読める）：書き間違いではなく、まだ
    if (!op && /^\p{L}$/u.test(String.fromCodePoint(src.codePointAt(i)))) throw laterLex('英数字でない文字（π・日本語など）を使った名前', 'identifiers with non-ASCII characters', start);
    if (!op) throw new LexError(`使えない文字「${c}」があります`, start, `stray '${c}' in program`);
    i += op.length;
    toks.push({ t: 'op', v: op, from: start, to: i });
  }
  return toks;
}

/** C ではキーワードでない（変数名などに使える）が、C++ ではキーワードの語。`@lezer/cpp` は C++ の文法で読むので読めない */
export const CPP_ONLY_KEYWORDS = new Set([
  'new', 'delete', 'class', 'this', 'template', 'typename', 'namespace', 'private', 'public', 'protected', 'virtual',
  'operator', 'friend', 'try', 'catch', 'throw', 'using', 'explicit', 'mutable', 'export', 'final', 'override',
  'constexpr', 'decltype', 'nullptr', 'noexcept', 'concept', 'requires', 'co_await', 'co_yield', 'co_return',
  'dynamic_cast', 'static_cast', 'reinterpret_cast', 'const_cast', 'typeid', 'and', 'or', 'not', 'xor', 'bitand',
  'bitor', 'compl', 'and_eq', 'or_eq', 'xor_eq', 'not_eq',
]);

/**
 * C のソースの中で、C++ だけのキーワードの語を、同じ長さの別の名前（`___`）に置き換える。
 * 位置が変わらないので、`@lezer/cpp` の木の位置で元のソースを切り出せば、元の名前が読める（ADR-001）。
 * 文字列・文字・コメント・前処理の行の中は置き換えない。
 */
export function maskCppKeywords(src, extra = null) {
  let out = '';
  let last = 0;
  let toks;
  try {
    toks = tokenize(src);
  } catch {
    return src;   // 字句の誤りは、あとの構文解析で説明する
  }
  for (const tk of toks) {
    if (tk.t === 'id' && (CPP_ONLY_KEYWORDS.has(tk.v) || extra?.has(tk.v))) {
      out += src.slice(last, tk.from) + '_'.repeat(tk.v.length);
      last = tk.to;
    } else if (tk.t === 'op' && tk.v === '~') {
      // C の ~ はいつもビットの反転。@lezer/cpp は ~a をデストラクタの名前と読むので、同じ 1 文字の単項演算子 ! に見せかける（XR-083）
      out += src.slice(last, tk.from) + '!';
      last = tk.to;
    }
  }
  return out + src.slice(last);
}

/** 文字列・文字のリテラルの中身（エスケープを解いた文字コードの列） */
export function unescape(body, pos = 0, lang = 'cpp') {
  const codes = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') {
      // UTF-8 のバイト列にする（本物の処理系と同じ。日本語の文字は 3 バイト）
      const cp = body.codePointAt(i);
      if (cp > 0xffff) i++;
      for (const b of new TextEncoder().encode(String.fromCodePoint(cp))) codes.push(b);
      continue;
    }
    const n = body[++i];
    const simple = { n: 10, t: 9, r: 13, '0': 0, '\\': 92, "'": 39, '"': 34, a: 7, b: 8, f: 12, v: 11, '?': 63 };
    if (n === 'x') {
      let j = i + 1;
      while (j < body.length && /[0-9a-fA-F]/.test(body[j])) j++;
      codes.push(parseInt(body.slice(i + 1, j), 16) & 0xff);
      i = j - 1;
    } else if (/[0-7]/.test(n)) {
      let j = i;
      while (j < body.length && j < i + 3 && /[0-7]/.test(body[j])) j++;
      codes.push(parseInt(body.slice(i, j), 8) & 0xff);
      i = j - 1;
    } else if (n in simple) {
      codes.push(simple[n]);
    } else if ((n === 'u' || n === 'U') && new RegExp(`^[0-9a-fA-F]{${n === 'u' ? 4 : 8}}`).test(body.slice(i + 1))) {
      // \u0041・\U0001F600（文字コードで書く文字。XR-085）：その文字の UTF-8 のバイト列（本物の処理系と同じ）
      const len = n === 'u' ? 4 : 8;
      const cp = parseInt(body.slice(i + 1, i + 1 + len), 16);
      // C（C17）は、基本の文字（0xA0 より小さいコード。$ @ ` を除く）を \u で書けない（gcc も誤りとする。C++ は書ける）
      if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || (lang === 'c' && cp < 0xa0 && ![0x24, 0x40, 0x60].includes(cp))) throw new LexError(`\\${n}${body.slice(i + 1, i + 1 + len)} は文字のコードではありません`, pos, `\\${n}${body.slice(i + 1, i + 1 + len)} is not a valid universal character`);
      for (const b of new TextEncoder().encode(String.fromCodePoint(cp))) codes.push(b);
      i += len;
    } else {
      throw new LexError(`使えないエスケープ（\\${n}）があります`, pos, `unknown escape sequence: '\\${n}'`);
    }
  }
  return codes;
}
