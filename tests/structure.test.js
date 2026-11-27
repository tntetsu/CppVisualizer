/**
 * structure.test.js — 文の形の読み方（src/engine/structure.js）が、正しいプログラムを誤りとしないこと
 *
 * structure.js は `@lezer/cpp` が誤りを見つけたときにしか使わないので、正しいプログラムの比較テストでは通らない。
 * ここで、構文の正しいプログラム（サンプル・比較のケース・gcc が通すプログラム）のすべてを直接読ませ、誤りとしないことを確かめる。
 * 誤りのあるプログラムで gcc と同じ文面を返すことは、tests/compile-errors/ で比べる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { structureError } from '../src/engine/structure.js';
import { runC } from '../src/engine/c-debugger.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const pm = { loc: (pos) => ({ line: 1, column: pos + 1 }), end: (pos) => ({ line: 1, column: pos + 1 }) };

for (const dir of ['samples/c', 'tests/cases', 'tests/stricter', 'tests/unsupported']) {
  test(`正しい構文のプログラムを誤りとしない：${dir}`, () => {
    const files = readdirSync(join(ROOT, dir)).filter(f => f.endsWith('.c'));
    assert.ok(files.length > 0);
    for (const f of files) {
      const src = readFileSync(join(ROOT, dir, f), 'utf8');
      const e = structureError(src, pm);
      if (!e) continue;
      // 誤りを返すなら、それはエンジンがそのプログラムで実際に知らせる誤り（エスケープの誤りなど、文の形でないもの）と同じ
      let real = null;
      try { runC(src); } catch (x) { real = x; }
      assert.equal(e.gcc, real?.gcc, `${dir}/${f}: ${e.message} (${e.gcc})`);
    }
  });
}

test('正しい構文の、入門でよく使う形を誤りとしない', () => {
  const src = `#include <stdio.h>
#define N 3
typedef struct Node { int v; struct Node *next; } Node;
typedef int Score;
static int count = 0;
int add(int a, int b);
int add(int a, int b) { return a + b; }
int main(void) {
    int i, a[N] = {1, 2, 3}, *p = &a[0];
    Score s = 0;
    Node *head = (Node *)0;
    const char *msg = "x";
    for (int j = 0; j < N; j++) s += a[j];
    for (;;) break;
    while (i < 0) { i++; }
    do i--; while (i > 0);
    if (s > 0) s = 1; else if (s < 0) s = -1; else { s = 0; }
    switch (s) { case 1: case 2: s++; break; default: break; }
    struct Node n = {1, NULL};
    int m[2][2] = {{1, 2}, {3, 4}};
    s = sizeof(Node) + sizeof s + (int)sizeof(int[3]);
    p = head ? &head->v : p;
    { int inner = 1; (void)inner; }
    ;
    return add(s, *p) > 0 ? 0 : 1;
}
`;
  assert.equal(structureError(src, pm), null);
});

test('分からない形では何も言わずにやめる（閉じないかっこ・if の本体の case）', () => {
  assert.equal(structureError('int main(void) {\n    int a[3 = {0};\n', pm), null);
  assert.equal(structureError('int main(void) {\n    int x = 1;\n    switch (x) {\n    case 0:\n        if (x) case 1: x = 2;\n    }\n    return 0;\n}\n', pm), null);
});
