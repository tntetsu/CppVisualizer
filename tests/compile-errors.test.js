/**
 * compile-errors.test.js — 構文エラー・コンパイルエラーを gcc と比べる（最初のエラーの行と文面）
 *
 * tests/compile-errors/*.c は、本物の gcc もエラーにするプログラム。gcc の最初のエラー（main.c:行:桁: error: 文面）の
 * 行と文面が、エンジンのエラーの行と英語の文面（エラーを作る場所で日本語と対にしたもの）と同じかを比べる。
 * gcc の文面の引用符（‘’）は ' にそろえる。gcc が警告だけで通すもの（void の関数の return 1; など）を
 * エンジンがエラーにするかは、静的な検査の範囲として別に決める（ADR-004 に当たる。Phase 2）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGcc, runGpp, firstGccError } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = join(ROOT, 'tests/compile-errors');

for (const f of readdirSync(DIR).filter(x => x.endsWith('.c')).sort()) {
  test(`gcc と同じコンパイルエラー: ${f}`, () => {
    const src = readFileSync(join(DIR, f), 'utf8');
    const real = runGcc(src);
    assert.ok(real.compileError, 'gcc がエラーにしない');
    const g = firstGccError(real.compileError);
    let err = null;
    try { runC(src); } catch (e) { err = e; }
    assert.ok(err && (err.name === 'SyntaxError' || err.name === 'CompileError'), `エンジンがエラーにしない：${err?.message}`);
    // gcc の「; did you mean 'int'?」は綴りから推測した候補なので比べない
    const norm = (s) => s.replace(/[‘’]/g, "'").replace(/; did you mean '[^']*'\?$/, '');
    assert.deepEqual({ line: err.line, message: err.gcc }, { line: g.line, message: norm(g.message) });
  });
}

// C++（ADR-009）：tests/cpp-compile-errors/*.cpp を g++ の最初のエラーと比べる
const CPP_DIR = join(ROOT, 'tests/cpp-compile-errors');
for (const f of existsSync(CPP_DIR) ? readdirSync(CPP_DIR).filter(x => x.endsWith('.cpp')).sort() : []) {
  test(`g++ と同じコンパイルエラー: ${f}`, () => {
    const src = readFileSync(join(CPP_DIR, f), 'utf8');
    const real = runGpp(src);
    assert.ok(real.compileError, 'g++ がエラーにしない');
    const g = firstGccError(real.compileError);
    let err = null;
    try { runC(src, { lang: 'cpp' }); } catch (e) { err = e; }
    assert.ok(err && (err.name === 'SyntaxError' || err.name === 'CompileError'), `エンジンがエラーにしない：${err?.message}`);
    const norm = (s) => s.replace(/[‘’]/g, "'").replace(/; did you mean '[^']*'\?$/, '');
    assert.deepEqual({ line: err.line, message: err.gcc }, { line: g.line, message: norm(g.message) });
  });
}
