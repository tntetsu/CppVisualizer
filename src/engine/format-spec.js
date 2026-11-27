/**
 * format-spec.js — printf・scanf の書式と、渡した引数の型を照らし合わせる（ADR-004 の追記、Phase 2）
 *
 * 書式に合わない型の値を渡すと、本物では結果が決まらない（未定義動作。printf("%d", 1.5) は何が表示されるか決まらない）。
 * gcc は -Wall で警告（-Wformat）だけを出すが、エンジンは止める。書式が文字列リテラルなら静的な検査（check.js）で、
 * そうでなければ実行時（builtins.js）に、同じ関数で調べる。英語は gcc の警告と同じ文面にする。
 *
 * 照らし合わせ方は gcc の -Wall と同じ：整数は符号の違い（%d に unsigned）を問わず、順位（int・long・long long）を比べる。
 * %p はどのポインタでもよい（gcc は -pedantic のときだけ警告）。
 */
import { T, isInteger, isPointer, isCharType, isArray, promote, typeName, gccTypeName } from './types.js';

/** 可変長の引数に渡すときの型（float → double、int より小さい整数 → int） */
export function defaultPromotion(t) {
  if (t === T.float) return T.double;
  return promote(t);
}

/**
 * 書式の文字列（文字コードの列）を、値を受け取る指定の列にする。
 * printf の幅・精度の * も、int を受け取る 1 つの指定にする（star: 'width' | 'precision'）。
 * @returns {{ text: string, short: string, conv: string, len: string, star?: string }[]}
 */
export function formatSpecs(codes, fn) {
  const specs = [];
  const s = String.fromCharCode(...codes);
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '%') continue;
    let j = i + 1;
    if (s[j] === '%') { i = j; continue; }
    const stars = [];
    let suppress = false;
    if (fn === 'scanf' && s[j] === '*') { suppress = true; j++; }
    while (fn === 'printf' && '-+ 0#'.includes(s[j]) && j < s.length) j++;
    if (fn === 'printf' && s[j] === '*') { stars.push('width'); j++; }
    while (/[0-9]/.test(s[j] ?? '')) j++;
    if (fn === 'printf' && s[j] === '.') {
      j++;
      if (s[j] === '*') { stars.push('precision'); j++; }
      while (/[0-9]/.test(s[j] ?? '')) j++;
    }
    let len = '';
    while (/[hlLzjt]/.test(s[j] ?? '')) len += s[j++];
    const conv = s[j] ?? '';
    const text = s.slice(i, j + 1);
    const short = `%${len}${conv}`;   // gcc の文面の書き方（幅・精度・フラグを除く）
    for (const star of stars) specs.push({ text, short, conv: '*', len: '', star });
    if (!suppress) specs.push({ text, short, conv, len });
    i = j;
  }
  return specs;
}

const INT_RANK = { '': 3, hh: 3, h: 3, l: 4, z: 4, j: 4, t: 4, ll: 5 };
const SIGNED_NAME = { 3: 'int', 4: 'long int', 5: 'long long int' };
const UNSIGNED_NAME = { 3: 'unsigned int', 4: 'long unsigned int', 5: 'long long unsigned int' };
const SCANF_INT = {
  '': [['int', 'uint'], 'int', 'unsigned int'], h: [['short', 'ushort'], 'short int', 'short unsigned int'],
  hh: [['char', 'schar', 'uchar'], 'signed char', 'unsigned char'], l: [['long', 'ulong'], 'long int', 'long unsigned int'],
  ll: [['llong', 'ullong'], 'long long int', 'long long unsigned int'],
};

/** 指定が受け取る型：{ ok(t), name（gcc の書き方）}。エンジンが対応していない指定（%n・%Lf など）は null */
function expected(spec, fn) {
  const { conv, len } = spec;
  if (conv === '*') return { ok: (t) => isInteger(t) && promote(t).rank === 3, name: 'int' };
  if (fn === 'printf') {
    if ('diuxXoc'.includes(conv) && conv && INT_RANK[len] !== undefined && !(conv === 'c' && len)) {
      const rank = INT_RANK[len];
      const name = len === 'z' ? 'size_t' : ('di'.includes(conv) || conv === 'c' ? SIGNED_NAME : UNSIGNED_NAME)[rank];
      return { ok: (t) => isInteger(t) && promote(t).rank === rank, name };
    }
    if ('fFeEgG'.includes(conv) && conv && (len === '' || len === 'l')) return { ok: (t) => t === T.double, name: 'double' };
    if (conv === 's' && !len) return { ok: (t) => isPointer(t) && isCharType(t.to), name: 'char *' };
    if (conv === 'p' && !len) return { ok: (t) => isPointer(t), name: 'void *' };
    return null;
  }
  if ('diuxo'.includes(conv) && conv && SCANF_INT[len]) {
    const [kinds, sname, uname] = SCANF_INT[len];
    return { ok: (t) => isPointer(t) && kinds.includes(t.to.kind), name: `${'di'.includes(conv) ? sname : uname} *` };
  }
  if ('feg'.includes(conv) && conv && (len === '' || len === 'l')) {
    const want = len === 'l' ? T.double : T.float;
    return { ok: (t) => isPointer(t) && t.to === want, name: `${want.name} *` };
  }
  if ((conv === 's' || conv === 'c') && !len) return { ok: (t) => isPointer(t) && isCharType(t.to), name: 'char *' };
  return null;
}

const JA_NAME = { 'int': 'int', 'long int': 'long', 'long long int': 'long long', 'unsigned int': 'unsigned int', 'long unsigned int': 'unsigned long', 'long long unsigned int': 'unsigned long long', 'size_t': 'size_t（unsigned long）', 'double': 'double', 'char *': '文字列（char *）', 'void *': 'ポインタ' };

/** printf の型の違いの、直し方の手がかり */
function printfHint(spec, name, t) {
  const { conv } = spec;
  if (conv === '*') return '';
  if (name !== 'double' && t.floating) return '小数を表示するには %f を使います';
  if (name === 'double' && isInteger(t)) return '整数を表示するには %d を使います（小数として表示するなら (double) で変換します）';
  if (name === 'char *' && isInteger(t)) return '1 文字を表示するには %c を使います';
  if (isPointer(t) && isCharType(t.to)) return '文字列を表示するには %s を使います';
  if (isPointer(t)) return 'アドレスを表示するには %p を使います';
  if (isInteger(t) && !isPointer(t)) {
    const r = promote(t).rank;
    const use = r === 4 ? (t.signed ? '%ld' : '%lu か %zu') : r === 5 ? (t.signed ? '%lld' : '%llu') : (t.signed ? '%d' : '%u');
    return `${typeName(t)} の値には ${use} を使います${r === 4 && !t.signed ? '（sizeof・strlen の結果は unsigned long です）' : ''}`;
  }
  return '';
}

/** scanf の型の違いの、直し方の手がかり */
function scanfHint(spec, name, t, argNode) {
  if (!isPointer(t)) {
    const v = argNode?.type === 'Identifier' ? argNode.name : null;
    return `${v ? `&${v}` : '&x'} のように、変数の名前の前に & を付けます`;
  }
  if (isArray(t.to) && isCharType(t.to.of)) return '配列の名前は、それだけで先頭のアドレスになります（& を付けません）';
  if (t.to === T.double && spec.conv !== 's') return 'double の変数には %lf を使います';
  if (t.to === T.float) return 'float の変数には %f を使います';
  if (isInteger(t.to)) return `${typeName(t.to)} の変数には ${t.to.rank === 4 ? '%ld' : t.to.rank === 5 ? '%lld' : isCharType(t.to) ? '%c' : '%d'} を使います`;
  return '';
}

/** 書式を持つ関数：書式の種類（printf か scanf の書き方）と、書式が何番目の引数か（0 から） */
export const FORMAT_FUNCS = {
  printf: { kind: 'printf', fmt: 0 },
  sprintf: { kind: 'printf', fmt: 1 },
  snprintf: { kind: 'printf', fmt: 2 },
  scanf: { kind: 'scanf', fmt: 0 },
};

/**
 * 書式と引数を照らし合わせ、最初の誤りを返す（なければ null）
 * @param {string} name 関数の名前（FORMAT_FUNCS のどれか）
 * @param {number[]} codes 書式の文字コード
 * @param {object[]} types 書式のあとの引数の型（printf は可変長の引数の昇格のあと）
 * @param {object[]} [argNodes] 引数の式（説明に変数の名前を使う）
 * @param {object[]} [origTypes] 昇格の前の型（説明に使う。char を渡した、など）
 * @returns {{ ja: string, en: string, unsupported?: boolean }|null}
 */
export function formatIssue(name, codes, types, argNodes = [], origTypes = types) {
  const { kind: fn, fmt } = FORMAT_FUNCS[name];
  const specs = formatSpecs(codes, fn);
  for (let k = 0; k < specs.length; k++) {
    const spec = specs[k];
    const want = expected(spec, fn);
    if (!want) {
      return { ja: `${name} の書式 ${spec.text} はまだ対応していません`, en: `conversion '${spec.text}' is not supported yet`, unsupported: true };
    }
    const what = spec.star === 'width' ? `field width specifier '*'` : spec.star === 'precision' ? `field precision specifier '.*'` : `format '${spec.short}'`;
    const jaWhat = spec.star ? `${spec.text} の *（${spec.star === 'width' ? '幅' : '精度'}）` : spec.text;
    if (k >= types.length) {
      return {
        ja: `${name} の書式の ${jaWhat} に対応する値がありません（% の指定の数だけ、書式のあとに値を渡します）`,
        en: `${what} expects a matching '${want.name}' argument`,
      };
    }
    const t = types[k];
    if (want.ok(t)) continue;
    const orig = origTypes[k] ?? t;
    const hint = fn === 'printf' ? printfHint(spec, want.name, orig) : scanfHint(spec, want.name, t, argNodes[k]);
    const given = isPointer(t) || fn === 'printf' ? typeName(orig) : typeName(t);
    const pointee = want.name.replace(/ \*$/, '');
    const ja = fn === 'printf'
      ? `${name} の ${jaWhat} には ${JA_NAME[want.name] ?? want.name} の値を渡します（書式のあとの ${k + 1} つ目の値は ${given} です）。${hint}`
      : !isPointer(t)
        ? `scanf の ${jaWhat} には、値を入れる ${pointee} の変数のアドレスを渡します。${hint}`
        : `scanf の ${jaWhat} には ${pointee} の変数のアドレス（${want.name}）を渡します（書式のあとの ${k + 1} つ目は ${given} です）。${hint}`;
    return { ja: ja.replace(/。$/, ''), en: `${what} expects argument of type '${want.name}', but argument ${k + fmt + 2} has type '${gccTypeName(t)}'` };
  }
  return null;
}
