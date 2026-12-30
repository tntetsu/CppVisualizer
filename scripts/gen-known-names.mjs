/**
 * gen-known-names.mjs — 本物の gcc・g++ から、標準ライブラリの名前の表 src/engine/known-names.js を作る（ADR-053。手元だけ。gcc・g++ が要る）
 *
 *   node scripts/gen-known-names.mjs
 *
 * ヘッダーを 1 つずつ読み込ませ、前処理した結果に出てくる名前をすべて候補にして、本物に確かめる：
 * - C++：`using std::名前;` が通るもの（std:: の名前）
 * - C：型（`typedef 名前 …;` が通る）と、関数・変数（`(void)&名前;` が通る）。型と関数は分けて持つ（型は宣言の所で引くため）
 * _ で始まる名前は除く。ヘッダーが別のヘッダーを含むので、1 つの名前がいくつものヘッダーで使える。
 * 添える（勧める）ヘッダーは、名前と同じ名前のもの（array なら <array>）、PREFERRED に書いたもの、前処理した結果がいちばん短いもの、の順。
 */
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
/** C17 のヘッダー（tests/tools/library-limits.mjs と同じ。あちらはエンジンを読み込むので、ここには写しを書く） */
const C17_HEADERS = ['assert.h', 'complex.h', 'ctype.h', 'errno.h', 'fenv.h', 'float.h', 'inttypes.h', 'iso646.h', 'limits.h', 'locale.h',
  'math.h', 'setjmp.h', 'signal.h', 'stdalign.h', 'stdarg.h', 'stdatomic.h', 'stdbool.h', 'stddef.h', 'stdint.h', 'stdio.h', 'stdlib.h',
  'stdnoreturn.h', 'string.h', 'tgmath.h', 'threads.h', 'time.h', 'uchar.h', 'wchar.h', 'wctype.h'];
/** C++17 のヘッダー（後ろの 2 行は C のヘッダーの C++ の名前） */
const CPP17_HEADERS = ['algorithm', 'any', 'array', 'atomic', 'bitset', 'charconv', 'chrono', 'codecvt', 'complex', 'condition_variable', 'deque', 'exception', 'execution',
  'filesystem', 'forward_list', 'fstream', 'functional', 'future', 'initializer_list', 'iomanip', 'ios', 'iosfwd', 'iostream', 'istream', 'iterator', 'limits', 'list',
  'locale', 'map', 'memory', 'memory_resource', 'mutex', 'new', 'numeric', 'optional', 'ostream', 'queue', 'random', 'ratio', 'regex', 'scoped_allocator', 'set',
  'shared_mutex', 'sstream', 'stack', 'stdexcept', 'streambuf', 'string', 'string_view', 'system_error', 'thread', 'tuple', 'type_traits', 'typeindex', 'typeinfo',
  'unordered_map', 'unordered_set', 'utility', 'valarray', 'variant', 'vector',
  'cassert', 'cctype', 'cerrno', 'cfenv', 'cfloat', 'cinttypes', 'climits', 'clocale', 'cmath', 'csetjmp', 'csignal', 'cstdarg', 'cstddef', 'cstdint', 'cstdio', 'cstdlib', 'cstring', 'ctime',
  'cuchar', 'cwchar', 'cwctype'];

/** C++20 で増えたヘッダー（ヘッダーの名前だけを知る） */
const CPP20_HEADERS = ['barrier', 'bit', 'compare', 'concepts', 'coroutine', 'format', 'latch', 'numbers', 'ranges', 'semaphore', 'source_location', 'span', 'stop_token', 'syncstream', 'version'];

const dir = mkdtempSync(join(tmpdir(), 'known-names-'));
const cc = { c: ['gcc', '-std=c17'], cpp: ['g++', '-std=c++17'] };

const run = (cmd, args) => new Promise(done => execFile(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, LC_ALL: 'C' } }, (error, stdout, stderr) => done({ stdout, stderr })));
let serial = 0;

async function preprocessed(lang, h) {
  const f = join(dir, `h${serial++}.${lang}`);
  writeFileSync(f, `#include <${h}>\n`);
  return (await run(cc[lang][0], [cc[lang][1], '-E', '-P', f])).stdout;
}

/** 候補の名前のうち、line(名前) の行に誤りの出ないもの */
async function accepted(lang, h, names, line) {
  const f = join(dir, `t${serial++}.${lang}`);
  writeFileSync(f, `#include <${h}>\n${names.map(line).join('\n')}\n`);
  const r = await run(cc[lang][0], [cc[lang][1], '-fsyntax-only', '-w', '-fmax-errors=0', '-fno-diagnostics-show-caret', f]);
  const bad = new Set([...r.stderr.matchAll(/t\d+\.\w+:(\d+):\d+: (?:fatal )?error:/g)].map(m => Number(m[1]) - 2));
  return names.filter((_, i) => !bad.has(i));
}

const KEYWORDS = new Set(('alignas alignof and and_eq asm auto bitand bitor bool break case catch char char16_t char32_t class compl const const_cast constexpr continue decltype default delete do double '
  + 'dynamic_cast else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected public register '
  + 'reinterpret_cast restrict return short signed sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void '
  + 'volatile wchar_t while xor xor_eq').split(' '));

/** 前方宣言だけのヘッダーなどが先に来てしまう名前の、勧めるヘッダー */
const PREFERRED = Object.fromEntries(Object.entries({
  fstream: 'ofstream ifstream filebuf wfstream wifstream wofstream', sstream: 'stringstream ostringstream istringstream stringbuf', memory: 'unique_ptr shared_ptr weak_ptr allocator addressof',
  iterator: 'back_inserter front_inserter inserter back_insert_iterator front_insert_iterator insert_iterator next prev advance distance size data empty begin end cbegin cend rbegin rend reverse_iterator make_reverse_iterator iterator_traits',
  functional: 'hash plus minus multiplies divides modulus negate greater less greater_equal less_equal equal_to not_equal_to ref cref reference_wrapper', utility: 'swap move forward',
  algorithm: 'copy fill max min equal find count', cstddef: 'byte size_t ptrdiff_t nullptr_t max_align_t', cstdint: 'int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t intmax_t uintmax_t intptr_t uintptr_t',
  ctime: 'time_t clock_t time clock tm', cmath: 'sqrt pow sin cos tan exp log log10 floor ceil fabs', cstdlib: 'abs', cstdio: 'printf FILE', ios: 'ios_base streamsize hex dec oct left right internal fixed scientific boolalpha noboolalpha showpos noshowpos showpoint noshowpoint showbase noshowbase uppercase nouppercase skipws noskipws unitbuf nounitbuf hexfloat defaultfloat', random: 'uniform_int_distribution',
  iomanip: 'setw', future: 'promise', thread: 'this_thread', set: 'multiset', map: 'multimap',
}).flatMap(([h, ns]) => ns.split(' ').map(n => [n, h])));

/** ヘッダーごとの名前を、名前 → 使えるヘッダー（短い順）にまとめ、同じヘッダーの組ごとに書く */
function grouped(perHeader, sizes) {
  const of = new Map();
  for (const [h, names] of perHeader) for (const n of names) of.set(n, [...(of.get(n) ?? []), h]);
  const groups = new Map();
  for (const [n, hs] of of) {
    const own = (h) => (h.replace(/\.h$/, '') === n || PREFERRED[n] === h ? 0 : 1);
    const key = hs.sort((a, b) => own(a) - own(b) || sizes.get(a) - sizes.get(b)).join(' ');
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  return [...groups].map(([k, ns]) => [k, ns.sort().join(' ')]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

async function collect(lang, headers, line) {
  const per = [], sizes = new Map();
  const rest = headers.entries();
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (const [i, h] of rest) {
      const text = await preprocessed(lang, h);
      sizes.set(h, text.length);
      const names = [...new Set(text.match(/\b[A-Za-z]\w*\b/g) ?? [])].filter(n => !KEYWORDS.has(n) || (lang === 'c' && /^(wchar|char16|char32)_t$/.test(n)));
      per[i] = [h, await accepted(lang, h, names, line)];
    }
  }));
  return grouped(per, sizes);
}

const cHeaders = [...C17_HEADERS.filter(h => !['stdnoreturn.h', 'stdalign.h', 'iso646.h'].includes(h)), 'pthread.h', 'unistd.h'];
const tables = {
  CPP_NAMES: await collect('cpp', CPP17_HEADERS, n => `namespace t_${n} { using std::${n}; }`),
  C_TYPES: await collect('c', cHeaders, n => `typedef ${n} *t_${n};`),
  C_VALUES: await collect('c', cHeaders, n => `void f_${n}(void) { (void)&${n}; }`),
};

/** C のマクロ（CLOCKS_PER_SEC・DBL_MAX など）：ヘッダーを読み込んだあとに増える #define。関数・型の表にある名前は除く */
async function macros() {
  const defs = async (src) => {
    const f = join(dir, `m${serial++}.c`);
    writeFileSync(f, src);
    return [...(await run('gcc', ['-std=c17', '-dM', '-E', f])).stdout.matchAll(/^#define ([A-Za-z]\w*)/gm)].map(m => m[1]);
  };
  const base = new Set(await defs(''));
  const known = new Set([...tables.C_TYPES, ...tables.C_VALUES].flatMap(r => r[1].split(' ')));
  const per = await Promise.all(cHeaders.map(async h => [h, (await defs(`#include <${h}>\n`)).filter(n => !base.has(n) && !known.has(n))]));
  return grouped(per, new Map(cHeaders.map((h, i) => [h, i + (/^(threads|tgmath|pthread|unistd|inttypes|uchar|wchar)/.test(h) ? 100 : 0)])));
}
tables.C_MACROS = await macros();

/** クラスのメンバー（公開のもの）：継いだクラスの using で名前を引けるか */
const CLASSES = {
  vector: ['vector', 'vector<int>'], deque: ['deque', 'deque<int>'], map: ['map', 'map<int, int>'], unordered_map: ['unordered_map', 'unordered_map<int, int>'], set: ['set', 'set<int>'],
  multiset: ['set', 'multiset<int>'], unordered_set: ['unordered_set', 'unordered_set<int>'], queue: ['queue', 'queue<int>'], priority_queue: ['queue', 'priority_queue<int>'], stack: ['stack', 'stack<int>'],
  string: ['string', 'string'], unique_ptr: ['memory', 'unique_ptr<int>'], shared_ptr: ['memory', 'shared_ptr<int>'], weak_ptr: ['memory', 'weak_ptr<int>'], ostream: ['iostream', 'ostream'], istream: ['iostream', 'istream'],
  stringstream: ['sstream', 'stringstream'], exception: ['stdexcept', 'runtime_error'],
};
async function members() {
  const rest = Object.entries(CLASSES).entries(), out = [];
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (const [i, [cls, [h, type]]] of rest) {
      const names = [...new Set((await preprocessed('cpp', h)).match(/\b[A-Za-z]\w*\b/g) ?? [])].filter(n => !KEYWORDS.has(n));
      const ok = await accepted('cpp', h, names, n => `struct t_${n} : std::${type} { using std::${type}::${n}; };`);
      out[i] = [cls, ok.sort().join(' ')];
    }
  }));
  return out;
}
tables.CPP_MEMBERS = await members();
rmSync(dir, { recursive: true, force: true });

const gcc = execFileSync('gcc', ['-dumpfullversion'], { encoding: 'utf8' }).trim();
const q = (s) => `'${s}'`;
const body = Object.entries(tables).map(([name, rows]) => `const ${name} = [\n${rows.map(([h, ns]) => `  [${q(h)}, ${q(ns)}],`).join('\n')}\n];\n`).join('\n');
writeFileSync(join(ROOT, 'src/engine/known-names.js'), `/**
 * known-names.js — 本物の C・C++ の標準ライブラリにある名前の表（ADR-053。gcc ${gcc}）。
 * 表は手で直さず、node scripts/gen-known-names.mjs で作り直す
 *
 * まだ対応していない型・関数・クラスを、学習者の書き間違いのように知らせないために使う：この表にある名前は
 * 「C++ にはありますが、このツールはまだ対応していません」、ない名前は今までどおり「見つかりません」「宣言されていません」。
 * 各行は [使えるようにするヘッダー（勧めるものが先頭）, 名前の並び]。
 */
/* eslint-disable max-len */
${body}
const index = (rows) => new Map(rows.flatMap(([hs, ns]) => { const h = hs.split(' '); return ns.split(' ').map(n => [n, h]); }));
const cpp = index(CPP_NAMES), cTypes = index(C_TYPES), cValues = index(C_VALUES), cMacros = index(C_MACROS);

/** std:: の名前を使えるようにするヘッダーの一覧（なければ null） */
export const cppNameHeaders = (name) => cpp.get(name) ?? null;
/** C の標準ライブラリの型・関数や変数の名前を使えるようにするヘッダーの一覧（なければ null） */
export const cTypeHeaders = (name) => cTypes.get(name) ?? null;
export const cValueHeaders = (name) => cValues.get(name) ?? null;
export const cMacroHeaders = (name) => cMacros.get(name) ?? null;

const members = new Map(CPP_MEMBERS.map(([c, ns]) => [c, new Set(ns.split(' '))]));
/** std:: のクラス（vector・string など）に、その名前の公開のメンバーがあるか */
export const hasStdMember = (cls, name) => !!members.get(cls)?.has(name);

const C_HEADERS = new Set(${q(C17_HEADERS.join(' '))}.split(' '));
const CPP_HEADERS = new Set(${q([...CPP17_HEADERS, ...CPP20_HEADERS].join(' '))}.split(' '));

/** 標準のヘッダーの名前か（C++ では <stdio.h> などの C の名前も） */
export const isStdHeader = (lang, h) => C_HEADERS.has(h) || (lang === 'cpp' && CPP_HEADERS.has(h));
`);
for (const [n, rows] of Object.entries(tables)) console.log(n, rows.length, '組', rows.reduce((a, r) => a + r[1].split(' ').length, 0), '個');
