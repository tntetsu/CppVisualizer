/**
 * check.test.js — 静的な検査のうち、gcc と文面を比べられないもの
 *
 * gcc ではリンクのエラーになるもの（main がない・定義のない関数）と、gcc が警告だけで通すがエンジンはエラーにするもの
 * （#include のない関数の呼び出し。gcc 13 は implicit declaration の警告）。gcc より厳しくする範囲は Phase 2 で決める（ADR-004 に当たる）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC } from '../src/engine/c-debugger.js';

const err = (src) => {
  try { runC(src); } catch (e) { return e; }
  assert.fail('エラーにならなかった');
};

test('main がない', () => {
  const e = err('int f(void) { return 1; }\n');
  assert.equal(e.name, 'CompileError');
  assert.equal(e.gcc, "undefined reference to `main'");
});

test('宣言だけで定義のない関数を呼ぶ', () => {
  const e = err('int f(int x);\nint main(void) {\n    return f(1);\n}\n');
  assert.equal(e.gcc, "undefined reference to `f'");
  assert.equal(e.line, 3);
});

test('#include のない標準ライブラリの関数（gcc 13 は警告だけ）', () => {
  const e = err('int main(void) {\n    printf("x");\n    return 0;\n}\n');
  assert.equal(e.gcc, "implicit declaration of function 'printf'");
});

test('同じ名前の変数を同じブロックで 2 回宣言する', () => {
  const e = err('int main(void) {\n    int x = 1;\n    int x = 2;\n    return 0;\n}\n');
  assert.equal(e.line, 3);
  assert.equal(e.gcc, "redeclaration of 'x' with no linkage");
});

test('中身の定義されていない構造体の変数', () => {
  const e = err('struct P;\nint main(void) {\n    struct P p;\n    return 0;\n}\n');
  assert.equal(e.gcc, "storage size of 'p' isn't known");
});

// tests/stricter/*.c：gcc は（警告だけで）通すが、エンジンはエラーにする・まだ対応していないプログラム。
// gcc より厳しくする範囲は Phase 2 で決める（ADR-004 に当たる）。それまでは、この一覧で動きを固定する
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGcc } from './tools/gcc-oracle.js';

const STRICTER = join(resolve(new URL('..', import.meta.url).pathname), 'tests/stricter');
for (const f of readdirSync(STRICTER).filter(x => x.endsWith('.c')).sort()) {
  test(`gcc は通すが、エンジンはエラーにする：${f}`, () => {
    const src = readFileSync(join(STRICTER, f), 'utf8');
    assert.equal(runGcc(src).compileError, null);
    const e = err(src);
    assert.ok(['SyntaxError', 'CompileError'].includes(e.name), e.message);
  });
}

test('変数のない宣言（int;）は通す（gcc は useless type name の警告）', () => {
  const r = runC('int main(void) {\n    int;\n    return 3;\n}\n');
  assert.equal(r.exitCode, 3);
});
