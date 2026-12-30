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
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { openSite } from '../scripts/lib/c-page.mjs';
import { MAX_CALL_DEPTH } from '../src/engine/interpreter.js';

const TABS = ['state', 'trace', 'exectrace', 'subst', 'exprtrace', 'colorbox', 'heatmap', 'calltree', 'lifetime', 'controlflow', 'memory', 'objgraph'];

// 動いていないプロセスが残した一時的な JSON（pid は Linux の上限より大きい数）。C++ 版・C 版の 2 か所。ビルドが消すことを下のテストで確かめる
const SAMPLES = ['../web/samples/', '../web/c/samples/'].map(d => new URL(d, import.meta.url).pathname);
const STALE = SAMPLES.map(d => `${d}_ui-2000000000-0.json`);

let site;
before(async () => {
  for (const d of SAMPLES) mkdirSync(d, { recursive: true });
  for (const f of STALE) writeFileSync(f, '{}');
  site = await openSite({ port: 8167 });
});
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

test('書いたプログラムの一時的な JSON（samples/_ui-*.json）を残さない：閉じたら消える。動いていないプロセスの分はビルドが消す（台帳 XR-077）', async () => {
  const page = await site.open({ code: '#include <iostream>\nint main() { std::cout << 1; }\n', site: 'cpp' });
  await page.close();
  const mine = () => SAMPLES.map(d => readdirSync(d).filter(f => f.startsWith(`_ui-${process.pid}-`)).length);
  assert.ok(mine().every(n => n > 0), `一時的な JSON が 2 か所にない（このテストが何も確かめていない）：${mine()}`);
  await site.close();
  site = null;
  assert.deepEqual(mine(), [0, 0]);
  assert.deepEqual(STALE.filter(f => existsSync(f)), [], 'ビルドが、動いていないプロセスの一時的な JSON を消していない');
});
