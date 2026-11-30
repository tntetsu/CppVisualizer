/**
 * capture-spike.mjs — 全サンプル×全タブのスクリーンショットとブラウザのエラーを集める（Phase 0 で作成）
 *
 *   node scripts/capture-spike.mjs <出力ディレクトリ> [サンプルid...]
 *
 * ポートは 8128 を使う（Java は 8126・8127）。
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from './build.mjs';
import { serveFree } from './lib/serve-free.mjs';
import { waitForCode } from './lib/page-ready.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = resolve(process.argv[2] ?? 'spike-shots');
const only = process.argv.slice(3);
mkdirSync(OUT, { recursive: true });

const all = await build();
const srv = await serveFree({ servedir: join(ROOT, 'web'), host: '127.0.0.1', port: 8128 });   // ふさがっていたら次のポート（XR-010）
const ctx = srv.ctx;

const browser = await chromium.launch();
const report = [];

async function capture(label, url) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(url, { waitUntil: 'networkidle' });
  await waitForCode(page, url);   // ?code= のサンプルを読み終えてから実行する（XR-011。HAR-025）
  await page.click('#btn-run');
  await page.waitForTimeout(400);
  const runError = await page.locator('#error-msg').evaluate(el => (el.hidden ? '' : el.textContent.trim()));
  const tabs = await page.locator('#view-tabs [data-view]').evaluateAll(els => els.map(e => e.dataset.view));
  // 途中の状態（人にやさしい単位で 12 ステップ）と最後の状態を撮る
  for (const [pos, act] of [['mid', async () => {
                              if (await page.locator('#btn-start').isEnabled()) await page.click('#btn-start');
                              for (let i = 0; i < 12 && await page.locator('#btn-human-forward').isEnabled(); i++) await page.click('#btn-human-forward');
                            }],
                            ['end', async () => { if (await page.locator('#btn-end').isEnabled()) await page.click('#btn-end'); }]]) {
    await act();
    for (const t of tabs) {
      await page.click(`#view-tabs [data-view="${t}"]`);
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(OUT, `${label}__${pos}__${t}.png`) });
    }
  }
  report.push({ label, runError, errors: [...new Set(errors)], tabs });
  await page.close();
}

for (const s of all.c) {
  if (only.length && !only.includes(s.id)) continue;
  await capture(`c_${s.id}`, `http://127.0.0.1:${srv.port}/c/?code=samples/${s.id}.json`);
}
// C++ 版（サイトの直下。Phase 5d）
for (const s of all.cpp ?? []) {
  if (only.length && !only.includes(s.id)) continue;
  await capture(`cpp_${s.id}`, `http://127.0.0.1:${srv.port}/?code=samples/${s.id}.json`);
}

writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
for (const r of report) console.log(r.label.padEnd(26), r.runError ? `RUN-ERROR: ${r.runError}` : 'ok', r.errors.length ? `\n    ${r.errors.join('\n    ')}` : '');
await browser.close();
await ctx.dispose();
