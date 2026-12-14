/**
 * oracle.test.js — 本物の gcc と比べる（出力のバイト列と終了コード）
 *
 * tests/cases/*.c と samples/c/*.c を、gcc でコンパイル・実行した結果と、エンジンの結果で比べる。
 * 入力は同じ名前の .stdin。比べるのは未定義動作のないプログラムだけ（未定義動作は ub.test.js で、検出することを確かめる）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGcc, runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const dirs = ['tests/cases', 'samples/c'].map(d => join(ROOT, d)).filter(existsSync);

for (const dir of dirs) {
  for (const f of readdirSync(dir).filter(x => x.endsWith('.c')).sort()) {
    test(`gcc と同じ出力・終了コード: ${dir.slice(ROOT.length + 1)}/${f}`, () => {
      const src = readFileSync(join(dir, f), 'utf8');
      const stdinFile = join(dir, f.replace(/\.c$/, '.stdin'));
      const stdin = existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '';
      const real = runGcc(src, stdin);
      assert.equal(real.compileError, null, `gcc がコンパイルできない：${real.compileError}`);
      const mine = runC(src, { stdin, maxSteps: 2_000_000 });
      // 名前が _anyorder の題材（C の pthread。ADR-048 段階 3）：行の順は本物では決まらないので、行を並べ替えて比べる
      const lines = (t) => (f.includes('_anyorder') ? t.split('\n').sort().join('\n') : t);
      assert.equal(lines(Buffer.from(mine.stdout).toString('utf8')), lines(real.stdout.toString('utf8')));
      assert.equal(mine.exitCode, real.exitCode);
    });
  }
}

// C++（ADR-009）：tests/cpp-cases/*.cpp と samples/cpp/*.cpp を g++ と比べる
const cppDirs = ['tests/cpp-cases', 'samples/cpp'].map(d => join(ROOT, d)).filter(existsSync);
for (const dir of cppDirs) {
  for (const f of readdirSync(dir).filter(x => x.endsWith('.cpp')).sort()) {
    test(`g++ と同じ出力・終了コード: ${dir.slice(ROOT.length + 1)}/${f}`, () => {
      const src = readFileSync(join(dir, f), 'utf8');
      const stdinFile = join(dir, f.replace(/\.cpp$/, '.stdin'));
      const stdin = existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '';
      const real = runGpp(src, stdin);
      assert.equal(real.compileError, null, `g++ がコンパイルできない：${real.compileError}`);
      const mine = runC(src, { stdin, lang: 'cpp', maxSteps: 2_000_000 });
      // 名前が _anyorder の題材（スレッド。ADR-048）：行の順は本物では決まらないので、行を並べ替えて比べる
      const lines = (t) => (f.includes('_anyorder') ? t.split('\n').sort().join('\n') : t);
      assert.equal(lines(Buffer.from(mine.stdout).toString('utf8')), lines(real.stdout.toString('utf8')));
      assert.equal(mine.exitCode, real.exitCode);
    });
  }
}
