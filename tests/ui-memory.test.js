/**
 * ui-memory.test.js — C の画面の正しさを、ブラウザで開いて機械で判定する（docs/harness-plan.md 2-1、ADR-005）
 *
 * Phase 1 では、メモリのビューの矢印がどこを指すかを、人がスクリーンショットを見て判定していた。ここでは、
 * 実際のサイト（web/c/）を Playwright で開き、ADR-005 の例の場面で、矢印の元と先の印（data-ref-var・data-ref-cell・
 * data-ref-heap）と、箱の置き場所・描き方を DOM で確かめる。矢印（SVG の線）が描かれていることも確かめる。
 * Playwright の Chromium が要る（npx playwright install chromium。CI でも入れる）。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openSite } from '../scripts/lib/c-page.mjs';

let site;
before(async () => { site = await openSite({ port: 8161 }); });
after(async () => { await site?.close(); });

const prog = (body, pre = '') => `#include <stdio.h>\n#include <stdlib.h>\n${pre}\nint main(void) {\n${body}\n    int end = 0;\n    return end;\n}\n`;
/** 最後の文（return）の時点のメモリのビュー */
const memoryAtEnd = (code) => site.open({ code, end: true, humanBack: 1, tab: 'memory' });
/** 変数の行（呼び出しの番号|名前）の属性 */
const rowAttr = (page, key, attr) => page.locator(`[data-var="${key}"]`).getAttribute(attr);

test('ADR-005 例 1（画面）：swap の中の p・q から、main の x・y の行へ矢印', async () => {
  const page = await site.open({ sample: '30_pointers_swap', human: 6, tab: 'memory' });
  assert.equal(await rowAttr(page, '2|p', 'data-ref-var'), '1|x');
  assert.equal(await rowAttr(page, '2|q', 'data-ref-var'), '1|y');
  assert.equal(await page.locator('.mv-var-row[data-var="2|p"] .mv-ref-indicator').textContent(), '&x');
  assert.ok(await page.locator('svg.mv-arrows path.mv-arrow').count() >= 2, '矢印が描かれていない');
  assert.deepEqual(page.errors, []);
});

test('ADR-005 例 1（画面）：p = &a[2] は、フレームの中の a の箱の 2 番のマスへ。a はヒープの側に出ない', async () => {
  const page = await memoryAtEnd(prog('    int a[4] = {10, 20, 30, 40};\n    int *p = &a[2];'));
  const box = page.locator('[data-var="1|a"] .mv-inline-box');
  const id = await box.getAttribute('data-heap-id');
  assert.equal(await rowAttr(page, '1|p', 'data-ref-cell'), `${id}|2`);
  assert.equal(await box.locator('[data-cell-key="2"] .mv-cell-val').textContent(), '30');
  assert.equal(await page.locator('.mv-heap-content .mv-heap-obj').count(), 0);
  assert.deepEqual(page.errors, []);
});

test('ADR-005 例 2・4（画面）：malloc の領域はヒープの側に描き、free したら薄く（freed）', async () => {
  const page = await memoryAtEnd(prog('    int *h = malloc(sizeof(int) * 2);\n    h[0] = 1;\n    int *g = malloc(sizeof(int));\n    free(g);'));
  const heap = page.locator('.mv-heap-content .mv-heap-obj');
  assert.equal(await heap.count(), 2);
  const titles = await heap.locator('.mv-heap-title').allTextContents();
  assert.ok(titles.some(t => /malloc int \[2\]$/.test(t)), titles.join(' / '));
  assert.ok(titles.some(t => /\(freed\)$/.test(t)), titles.join(' / '));
  assert.equal(await page.locator('.mv-heap-obj--stale').count(), 1);
  assert.match(await rowAttr(page, '1|h', 'data-ref-cell') ?? '', /^\d+\|0$/);   // h は malloc の領域の 0 番のマスへ
  assert.deepEqual(page.errors, []);
});

test('ADR-005 例 3（画面）：2 次元配列の行は、外の箱の中に入れ子で描く', async () => {
  const page = await memoryAtEnd(prog('    int m[2][3] = {{1, 2, 3}, {4, 5, 6}};\n    int *q = &m[1][2];'));
  const rows = page.locator('[data-var="1|m"] > .mv-inline-box > .mv-heap-cell--box > .mv-inline-box');
  assert.equal(await rows.count(), 2);
  const rowId = await rows.nth(1).getAttribute('data-heap-id');
  assert.equal(await rowAttr(page, '1|q', 'data-ref-cell'), `${rowId}|2`);
  assert.deepEqual(page.errors, []);
});

test('ADR-005（画面）：連結リストのノードの next から、次のノードの箱へ矢印', async () => {
  const page = await memoryAtEnd(prog(
    '    struct N *b = malloc(sizeof(struct N));\n    b->v = 2;\n    b->next = NULL;\n    struct N *a = malloc(sizeof(struct N));\n    a->v = 1;\n    a->next = b;',
    'struct N { int v; struct N *next; };'));
  const aBox = await rowAttr(page, '1|a', 'data-ref-heap');
  const bBox = await rowAttr(page, '1|b', 'data-ref-heap');
  assert.ok(aBox && bBox && aBox !== bBox);
  const next = page.locator(`.mv-heap-obj[data-heap-id="${aBox}"] [data-cell-key="next"]`);
  assert.equal(await next.getAttribute('data-ref-heap'), bBox);
  assert.deepEqual(page.errors, []);
});

test('ADR-006 例 6（画面）：終わった時点で、解放し忘れた malloc の領域をヒープの側に色を付けて描く。解放した領域は描かない', async () => {
  const code = '#include <stdlib.h>\ntypedef struct Node { int v; struct Node *next; } Node;\nint main(void) {\n    Node *head = NULL;\n    for (int i = 1; i <= 3; i++) {\n        Node *n = malloc(sizeof(Node));\n        n->v = i;\n        n->next = head;\n        head = n;\n    }\n    int *arr = malloc(4 * sizeof(int));\n    free(arr);\n    return 0;\n}\n';
  const page = await site.open({ code, end: true, tab: 'memory' });
  const leaked = page.locator('.mv-heap-content .mv-heap-obj--leaked');
  assert.equal(await leaked.count(), 3);
  assert.equal(await page.locator('.mv-heap-content .mv-heap-obj').count(), 3);   // free した arr は描かない
  for (const t of await leaked.locator('.mv-heap-title').allTextContents()) assert.match(t, /malloc Node \(not freed\)$/);
  assert.ok(await page.locator('svg.mv-arrows path.mv-arrow').count() >= 2, 'next の矢印が描かれていない');
  assert.equal(await page.locator('.console-line--warn').count(), 1);
  // 終わる前（return の文）では、まだ描かない
  const before = await site.open({ code, end: true, humanBack: 1, tab: 'memory' });
  assert.equal(await before.locator('.mv-heap-obj--leaked').count(), 0);
  assert.deepEqual([...page.errors, ...before.errors], []);
});

test('ADR-007 例 1（画面）：注意は、コンソールの最初の行として、最初から見える', async () => {
  const page = await site.open({ code: '#include <stdio.h>\nint main(void) {\n    int x = 0;\n    if (x = 1) {\n        printf("one\\n");\n    }\n    return 0;\n}\n', lang: 'ja' });
  const warn = page.locator('.console-line--warn');
  assert.equal(await warn.count(), 2);
  assert.match(await warn.nth(0).textContent(), /^⚠ 注意（3行目）: 変数 x に値を入れていますが/);
  assert.match(await warn.nth(1).textContent(), /^⚠ 注意（4行目）: if の条件で = を使っています/);
  assert.deepEqual(page.errors, []);
});

test('ADR-005 の追記（台帳 XR-006）：HEAP の箱の番号は確保した順（連結リストで、内側の cur が最後のノードを指していても #0 は最初のノード）', async () => {
  // 19_linked_list の add(&head, 3) の中の cur->next = node;（3 つ目をつなぐ所）
  const page = await site.open({ sample: '19_linked_list', human: 31, tab: 'memory' });
  const boxes = page.locator('.mv-heap-content .mv-heap-obj');
  assert.equal(await boxes.count(), 3);
  const order = [];
  for (const b of await boxes.all()) {
    const id = await b.getAttribute('data-heap-id');
    const value = (await b.locator('[data-cell-key="value"]').textContent()).replace(/\s/g, '');
    order.push(`${id}:${value}`);
  }
  assert.deepEqual(order, ['0:value:1', '1:value:2', '2:value:3']);
  assert.deepEqual(page.errors, []);
});

test('ADR-011 の追記（台帳 XR-008）：派生クラスの箱は、基底クラスから受け継いだフィールドと自分のフィールドを、クラスの名前を添えた枠で分ける', async () => {
  // 41_inheritance の new Cat のあと（Dog d・Cat c・Animal a はフレームの中、new Cat はヒープ）
  const page = await site.open({ sample: '41_inheritance', human: 47, tab: 'memory', site: 'cpp' });
  const groupsOf = (loc) => loc.locator('.mv-field-group').evaluateAll(gs => gs.map(g => `${g.dataset.group}:${[...g.querySelectorAll('[data-cell-key]')].map(c => c.dataset.cellKey).join(',')}`));
  assert.deepEqual(await groupsOf(page.locator('[data-var="1|c"]')), ['Animal:name', 'Cat:lives']);
  assert.deepEqual(await groupsOf(page.locator('[data-var="1|d"]')), ['Animal:name']);
  assert.deepEqual(await groupsOf(page.locator('[data-var="1|a"]')), []);   // 基底クラスのないクラスは分けない
  assert.deepEqual(await groupsOf(page.locator('.mv-heap-content .mv-heap-obj')), ['Animal:name', 'Cat:lives']);
  assert.deepEqual(page.errors, []);
});

test('ADR-005 の追記（台帳 XR-003）：文字列リテラルの箱は、HEAP の箱のあとの「Static」の小見出しの下に描く（malloc の箱は HEAP のまま）', async () => {
  const page = await memoryAtEnd(prog('    const char *msg = "hi";\n    int *a = malloc(sizeof(int) * 2);\n    a[0] = 1;'));
  const heap = page.locator('.mv-heap-content');
  // HEAP の直下：malloc の箱。Static の区分：文字列リテラルの箱
  const direct = await heap.locator(':scope > .mv-heap-obj .mv-heap-title').allTextContents();
  const statics = await heap.locator('.mv-heap-section[data-section="static"] .mv-heap-obj .mv-heap-title').allTextContents();
  assert.equal(direct.length, 1);
  assert.match(direct[0], /malloc int \[2\]/);
  assert.equal(statics.length, 1);
  assert.match(statics[0], /string literal char \[3\]/);
  assert.equal((await heap.locator('.mv-heap-section-title').textContent()).trim(), 'Static');
  // 矢印の先は変わらない（msg の行から文字列リテラルの箱へ）
  const id = await heap.locator('.mv-heap-section .mv-heap-obj').getAttribute('data-heap-id');
  assert.equal(await rowAttr(page, '1|msg', 'data-ref-cell'), `${id}|0`);
  assert.deepEqual(page.errors, []);
});
