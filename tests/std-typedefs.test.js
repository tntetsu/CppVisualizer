/**
 * std-typedefs.test.js — size_t・ptrdiff_t・<stdint.h> の int32_t などが、どのヘッダーを含めると使えるかを本物と比べる（ADR-041）
 *
 * src/engine/std-typedefs.js の表は、gcc 13（-std=c17）・g++ 13（-std=c++17）で調べたもの。C++ ではヘッダーが別のヘッダーを含むので、
 * <iostream> だけで int32_t が使え、<utility> だけでは size_t が使えない（std::size_t は使える）。
 * 対応しているヘッダーのそれぞれについて、1 つの名前を 1 つの関数で宣言したファイルを本物でコンパイルし、誤りの出た行から
 * 「使える名前」を取り出して、エンジンが同じ名前だけを通すかを比べる。C++ では名前空間の外の名前と std:: の名前の両方。
 * 型の大きさ・符号は、sizeof と -1 を入れた値を本物と比べる。本物の結果は tests/.cache/ に残る（gcc-oracle.js）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGcc, runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';
import { KNOWN_HEADERS, CPP_HEADERS } from '../src/engine/parse.js';
import { STD_TYPEDEF_NAMES } from '../src/engine/std-typedefs.js';

const NAMES = [...STD_TYPEDEF_NAMES];

/** 本物で使える名前（1 行に 1 つの関数。誤りの出た行の名前を除く） */
function realNames(lang, header, prefix) {
  const fn = (n) => lang === 'c' ? `void f_${n}(void) { ${n} x = 0; (void)x; }` : `void f_${n}() { ${prefix}${n} x = 0; (void)x; }`;
  const src = `#include <${header}>\n${NAMES.map(fn).join('\n')}\nint main(${lang === 'c' ? 'void' : ''}) { return 0; }\n`;
  const r = lang === 'c' ? runGcc(src) : runGpp(src);
  const bad = new Set([...(r.compileError ?? '').matchAll(/main\.c(?:pp)?:(\d+):\d+: error/g)].map(m => Number(m[1])));
  return NAMES.filter((_, i) => !bad.has(i + 2));
}

/** エンジンで使える名前 */
function engineNames(lang, header, prefix) {
  return NAMES.filter(n => {
    const src = `#include <${header}>\nint main(${lang === 'c' ? 'void' : ''}) {\n    ${prefix}${n} x = 0;\n    (void)x;\n    return 0;\n}\n`;
    try { runC(src, { lang }); return true; } catch { return false; }
  });
}

test('ADR-041: C の各ヘッダーで使える size_t・int32_t などが gcc と同じ', () => {
  for (const h of KNOWN_HEADERS) assert.deepEqual(engineNames('c', h, ''), realNames('c', h, ''), `<${h}>`);
});

test('ADR-041: C++ の各ヘッダーで使える size_t・std::size_t・int32_t・std::int32_t などが g++ と同じ', () => {
  for (const h of Object.keys(CPP_HEADERS)) {
    assert.deepEqual(engineNames('cpp', h, ''), realNames('cpp', h, ''), `<${h}>`);
    assert.deepEqual(engineNames('cpp', h, 'std::'), realNames('cpp', h, 'std::'), `<${h}> の std::`);
  }
});

test('ADR-041: 型の大きさと符号が本物と同じ（sizeof と -1 を入れた値）', () => {
  const body = NAMES.map(n => `    { ${n} x = (${n})-1; printf("${n} %zu %d\\n", sizeof(${n}), x > 0); }`).join('\n');
  const src = `#include <stdio.h>\n#include <stdint.h>\n#include <stddef.h>\nint main(void) {\n${body}\n    return 0;\n}\n`;
  const real = runGcc(src).stdout.toString();
  const out = runC(src).stdout;
  assert.equal(typeof out === 'string' ? out : Buffer.from(out).toString(), real);
});

test('ADR-041: ヘッダーを含めないと size_t は使えない（gcc と同じ文面）', () => {
  let err = null;
  try { runC('int main(void) {\n    size_t n = 1;\n    return (int)n;\n}\n'); } catch (e) { err = e; }
  assert.equal(err?.gcc, "unknown type name 'size_t'");
  assert.equal(err?.line, 2);
});
