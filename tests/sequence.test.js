/**
 * sequence.test.js — 順序の決まっていない書き換え（i = i++ + 1 など。未定義動作）を見つけることを、gcc の警告と比べる
 *
 * C では、1 つの式の中の評価の順序の多くが決まっていない。同じ変数を 2 回書き換える・書き換えと別の読み出しを順序を決めずに
 * 行うと未定義動作になる（本物の結果は、コンパイラや最適化で変わる）。本物の出力とは比べられないので、gcc の
 * -Wsequence-point の警告（operation on 'i' may be undefined）と、エンジンのエラーの行・文面が同じかを比べる。
 * 順序が決まっている書き方（&&・||・?:・, の前後、別々の変数）は、どちらも何も言わないことも確かめる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gccWarnings, runGcc } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

const prog = (stmt) => `#include <stdio.h>\nint f(int x, int y) { return x + y; }\nint main(void) {\n    int i = 1, j = 2, k = 3, a[5] = {0}, *p = &j;\n    ${stmt}\n    printf("%d %d %d %d\\n", i, j, k, a[1]);\n    return 0;\n}\n`;

// 未定義動作（gcc が警告し、エンジンが止める）
const UNDEFINED = [
  'i = i++ + 1;',
  'i = ++i;',
  'i++ + i++;',
  'k = i++ + i;',
  'k = i + i--;',
  'a[i] = i++;',
  'a[i++] = i;',
  'i += i++;',
  'k = f(i++, i);',
  'k = (i = 2) + i;',
  'i = j = i++;',
  'k = i++ * (j + i);',
];
// 順序が決まっている・別々の変数（どちらも何も言わない）
const DEFINED = [
  'i = i + 1;',
  'i++;',
  'i += j;',
  'i = j = k;',
  'a[i] = i + 1;',
  'a[i++] = j;',
  'k = i++ + j++;',
  'k = i++ && i++;',
  'k = i-- || i;',
  'k = i ? i++ : i--;',
  'k = (i++, i++, i);',
  'k = f(i, i);',
  'for (i = 0; i < 3; i++) k += i;',
  '*p = j + 1;',
  'k = -i++;',
  'k = (*&"ab")[1];',
];

for (const stmt of UNDEFINED) {
  test(`未定義動作を gcc と同じく見つける：${stmt}`, () => {
    const src = prog(stmt);
    const warn = gccWarnings(src, ['-Wsequence-point']);
    assert.ok(warn.length > 0, 'gcc が警告しない（例の誤り）');
    assert.equal(runGcc(src).compileError, null, 'gcc は警告だけで通す');
    let err = null;
    try { runC(src); } catch (e) { err = e; }
    assert.ok(err?.name === 'CompileError', `エンジンが止めない：${err?.message}`);
    assert.deepEqual({ line: err.line, message: err.gcc }, warn[0]);
    assert.match(err.message, /順序が決まっていません/);
  });
}

for (const stmt of DEFINED) {
  test(`順序が決まっている書き方は、gcc もエンジンも何も言わない：${stmt}`, () => {
    const src = prog(stmt);
    assert.deepEqual(gccWarnings(src, ['-Wsequence-point']), []);
    const mine = runC(src);
    const real = runGcc(src);
    assert.equal(Buffer.from(mine.stdout).toString(), real.stdout.toString());
  });
}
