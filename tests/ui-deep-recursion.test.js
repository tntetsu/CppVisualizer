/**
 * ui-deep-recursion.test.js — 呼び出しの深さの上限まで再帰しても、画面が動く（HAR-033、台帳 XR-021）
 *
 * 上限を 3,000 段にして公開したところ、止まらない再帰のあとに画面（JSVisualizer の trace-builder.js の呼び出しツリー）が
 * 深さだけ再帰して JS のスタックを使い切り、ステップ実行の画面に移れなかった（2026-12-02）。エンジンのテストでは見つからない。
 * 上限（MAX_CALL_DEPTH）の深さで止まるプログラムを、ブラウザで最後まで進め、全タブを開いてエラーがないことを確かめる。
 * 上限を上げるときは、このテストが通ることを確かめる。ポートは 8167（ほかの画面のテストと並んで動く）。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openSite } from '../scripts/lib/c-page.mjs';
import { MAX_CALL_DEPTH } from '../src/engine/interpreter.js';

const TABS = ['state', 'trace', 'exectrace', 'subst', 'exprtrace', 'colorbox', 'heatmap', 'calltree', 'lifetime', 'controlflow', 'memory', 'objgraph'];

let site;
before(async () => { site = await openSite({ port: 8167 }); });
after(async () => { await site?.close(); });

test(`HAR-033：止まらない再帰が上限（${MAX_CALL_DEPTH} 段）で止まったあとも、画面が最後まで進み、全タブでエラーが出ない`, async () => {
  const code = '#include <stdio.h>\nint f(int n) { return f(n + 1); }\nint main(void) {\n    printf("%d\\n", f(0));\n    return 0;\n}\n';
  const page = await site.open({ code, end: true, lang: 'ja' });
  const text = await page.evaluate(() => document.body.innerText);
  assert.match(text, new RegExp(`このツールで扱える深さ（${MAX_CALL_DEPTH} 段）を超えました`));
  const steps = text.match(/(\d+) \/ (\d+)/);
  assert.ok(steps && Number(steps[2]) > MAX_CALL_DEPTH, `ステップ実行の画面に移っていない（${steps?.[0]}）`);
  assert.equal(steps[1], steps[2], '最後まで進んでいない');
  for (const tab of TABS) {
    const el = page.locator(`#view-tabs [data-view="${tab}"]`);
    if (!(await el.isEnabled())) continue;
    await el.click();
    await page.waitForTimeout(200);
  }
  assert.deepEqual(page.errors, []);
});
