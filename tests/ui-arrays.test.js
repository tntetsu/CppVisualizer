/**
 * ui-arrays.test.js — 配列タブ・実行トレースの配列の図で、ポインタの指す配列を見せること（ADR-008）を、ブラウザで開いて確かめる
 *
 * 実際のサイト（web/c/）を Playwright で開き、配列タブ（.cb-array-block）のマス目と、マス目の下の印の行（.cb-ptr-row）を
 * DOM で読む。ポートは 8165（ui-memory.test.js と並んで動く）。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openSite } from '../scripts/lib/c-page.mjs';

let site;
before(async () => { site = await openSite({ port: 8165 }); });
after(async () => { await site?.close(); });

const prog = (body, pre = '') => `#include <stdio.h>\n#include <stdlib.h>\n${pre}\nint main(void) {\n${body}\n    int end = 0;\n    return end;\n}\n`;

/** 配列タブの、見出しが name の配列：マスの中身と、印の行（名前 → 番号） */
async function arrayBlock(page, name) {
  const block = page.locator('.cb-array-block').filter({ has: page.locator('.cb-array-name', { hasText: new RegExp(`^${name}$`) }) }).first();
  const cells = await block.locator('.cb-val-row .cb-cell').allTextContents();
  const marks = {};
  for (const row of await block.locator('.cb-ptr-row').all()) {
    const labels = await row.locator('.cb-cell').allTextContents();
    const i = labels.findIndex(s => s !== '');
    if (i >= 0) marks[labels[i]] = i;
  }
  const empty = await block.locator('.cb-empty').count() > 0;
  return { cells, marks, empty };
}
const chips = (page) => page.locator('#view-container .cb-chip').allTextContents().then(xs => xs.map(s => s.trim()));

test('ADR-008 例 1（画面）：int *a = malloc(…) の a を、配列タブに配列として描く。値を入れていないマスは ?', async () => {
  // a[0] = 5; のあと（free の前）
  const page = await site.open({ code: prog('    int *a = malloc(sizeof(int) * 3);\n    a[0] = 5;\n    free(a);'), human: 2, tab: 'colorbox' });
  assert.deepEqual(await chips(page), ['a[]']);
  assert.deepEqual((await arrayBlock(page, 'a')).cells, ['5', '?', '?']);
  assert.deepEqual(page.errors, []);
});

test('ADR-008 例 1（画面）：free したあとは「使えません」', async () => {
  const page = await site.open({ code: prog('    int *a = malloc(sizeof(int) * 3);\n    a[0] = 5;\n    free(a);'), end: true, humanBack: 1, tab: 'colorbox' });
  assert.equal((await arrayBlock(page, 'a')).empty, true);
  assert.deepEqual(page.errors, []);
});

test('ADR-008 例 2（画面）：bubble_sort の中でも、引数 arr の指す main の配列を描き、入れ替わりが見える', async () => {
  // bubble_sort の中で、最初の入れ替え（5 と 3）が済んだ時点
  const page = await site.open({ sample: '05_bubble_sort', human: 12, tab: 'colorbox' });
  const arr = await arrayBlock(page, 'arr');
  assert.equal(arr.empty, false);
  assert.deepEqual(arr.cells, ['3', '5', '8', '1', '2']);
  assert.equal(arr.marks.j, 0);
  assert.deepEqual(page.errors, []);
});

test('ADR-008 例 3（画面）：途中を指すポインタ p は、配列 a の 2 番の下の印。p 自身は配列にしない', async () => {
  const page = await site.open({ code: prog('    int a[4] = {10, 20, 30, 40};\n    int *p = a;\n    p = p + 2;'), end: true, humanBack: 1, tab: 'colorbox' });
  assert.deepEqual(await chips(page), ['a[]']);
  assert.deepEqual((await arrayBlock(page, 'a')).marks, { p: 2 });
  assert.deepEqual(page.errors, []);
});

test('ADR-008 例 3（画面）：実行トレースの配列の図にも、malloc の配列と印を描く', async () => {
  const page = await site.open({ code: prog('    int *a = malloc(sizeof(int) * 3);\n    int *p = a + 1;\n    *p = 7;\n    free(a);'), end: true, tab: 'exectrace' });
  const names = await page.locator('.et-col-diagram .cb-array-name').allTextContents();
  assert.ok(names.includes('a'), `図がない：${names}`);
  const marks = await page.locator('.et-col-diagram .cb-ptr-row .cb-cell').allTextContents();
  assert.ok(marks.includes('p'), 'p の印がない');
  assert.deepEqual(page.errors, []);
});

test('ADR-008 例 4（画面）：文字の配列のマスは \'c\' と書く', async () => {
  const page = await site.open({ code: prog('    char s[4] = "hi";'), end: true, humanBack: 1, tab: 'colorbox' });
  assert.deepEqual((await arrayBlock(page, 's')).cells, ["'h'", "'i'", "'\\0'", "'\\0'"]);
  assert.deepEqual(page.errors, []);
});

test('ADR-008 例 5（画面）：構造体を指すポインタ（連結リストのノード）は配列タブに出さない', async () => {
  const page = await site.open({ sample: '19_linked_list', human: 40, tab: 'colorbox' });
  // 配列として見せる変数がないので、配列タブはグレー（view-tab--empty）
  assert.equal(await page.locator('#view-tabs [data-view="colorbox"]').evaluate(el => el.classList.contains('view-tab--empty')), true);
  assert.deepEqual(page.errors, []);
});

test('ADR-008 の追記（台帳 XR-007）：構造体の配列のマスは、描く文字（Student{name: {…}, score: 82}）に合った幅にする。中の char の配列を 1 文字ずつ数えない', async () => {
  const pre = 'typedef struct {\n    char name[8];\n    int score;\n} Student;';
  const page = await site.open({ code: prog('    Student s[3] = {{"Alice", 82}, {"Bob", 95}, {"Carol", 78}};\n    s[0].score = 90;', pre), human: 2, tab: 'colorbox' });
  const cells = page.locator('.cb-array-block .cb-val-row .cb-cell');
  assert.equal(await cells.count(), 3);
  const sizes = await cells.evaluateAll(els => els.map(e => ({ w: e.getBoundingClientRect().width, fits: e.scrollWidth <= e.clientWidth + 1, text: e.textContent })));
  for (const c of sizes) {
    assert.ok(c.w < 260, `マスの幅 ${Math.round(c.w)}px（直す前は 450px ほど）`);
    assert.ok(c.fits, `文字がはみ出す：${c.text}`);
  }
  assert.match(sizes[0].text, /Student\{name: \{…\}, score: 90\}/);
  assert.deepEqual(page.errors, []);
});
