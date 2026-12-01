/**
 * ui-exprtrace.test.js — 式評価のビューの表が、入り切らないときに縮んで切れないこと（JSVisualizer の ADR-058）を、ブラウザで開いて確かめる
 *
 * 表を並べる入れ物（.xev-wrap）は縦に並べる flex で、はみ出したらスクロールする。表（.xev-section）が flex の既定のまま縮むと、
 * 入れ物がスクロールせず、表の中身が切れていた（マニュアルの画像を撮り直して見つけた）。ポートは 8166（ほかの画面のテストと並んで動く）。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openSite } from '../scripts/lib/c-page.mjs';

let site;
before(async () => { site = await openSite({ port: 8166 }); });
after(async () => { await site?.close(); });

test('JSVisualizer の ADR-058：式評価の表がたくさんあっても、表の中身は切れない（入れ物がスクロールする）', async () => {
  // 再帰のフィボナッチの深い所：表が 4 つ以上出て、ビューの高さに入り切らない
  const page = await site.open({ sample: '01_fibonacci', human: 9, tab: 'exprtrace', site: 'cpp', viewport: { width: 1280, height: 800 } });
  const r = await page.evaluate(() => {
    const w = document.querySelector('.xev-wrap');
    const secs = [...document.querySelectorAll('.xev-section:not(.xev-section--hidden)')].map(s => ({ h: s.clientHeight, sh: s.scrollHeight }));
    return { wrap: { h: w.clientHeight, sh: w.scrollHeight }, secs };
  });
  assert.ok(r.secs.length >= 4, `表が ${r.secs.length} つ（入り切らない場面にならない）`);
  assert.ok(r.wrap.sh > r.wrap.h, '入れ物がスクロールする高さになっていない（表が入り切っている）');
  for (const [i, s] of r.secs.entries()) assert.ok(s.h >= s.sh, `${i + 1} つ目の表が切れている（高さ ${s.h}px、中身 ${s.sh}px）`);
  assert.deepEqual(page.errors, []);
});
