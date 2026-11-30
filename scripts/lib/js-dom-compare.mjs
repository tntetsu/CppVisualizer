/**
 * js-dom-compare.mjs — JS 版の画面（JSVisualizer そのもの）を、変更前と変更後の 2 つの版で比べる（HAR-015）
 *
 * 組み込みサンプル（サンプルの選択欄）と記事の題材（web/samples/articles/*.json）のすべてで、5 つの時点 × 全タブの
 * 表示を比べる。取り込み・正規化・比べ方は dom-capture.mjs（C 版・Python 版・Java 版と同じ）。
 * 以前は PyVisualizer の scripts/capture-js-dom.mjs を使っていた（題材の選び方は同じ）。
 * scripts/check-siblings.mjs から使う。2 つの版の web/app.bundle.js は、呼ぶ前にビルドしてあること。
 *
 *   node scripts/lib/js-dom-compare.mjs <変更後の JSVisualizer> <変更前の JSVisualizer> <port>
 *
 * 終了コード：同じなら 0、違えば 1
 */
import { chromium } from 'playwright';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { captureScenes, compareRecords } from './dom-capture.mjs';
import { serveFree } from './serve-free.mjs';

const AFTER = resolve(process.argv[2]);
const BEFORE = resolve(process.argv[3]);
const PORT = Number(process.argv[4] ?? 8131);
// 除く題材：
// - 12-list-bug.json：上限（50,000 ステップ）まで回る無限ループ。全タブの描画に非常に時間がかかる（capture-js-dom.mjs と同じ）
// - 06-power-nobase.json：止まらない再帰。ブラウザの JS のスタックがあふれた所で止まるので、止まるまでのステップ数が
//   JIT の状態で実行のたびに変わる（2451 と 2446 など。HAR-015）
const SKIP = new Set(['12-list-bug.json', '06-power-nobase.json']);

// 配信のサーバー（esbuild）は、抜ける前に必ず止める（止めないとプロセスが残り、ポートとパイプを握る。HAR-017）
const servers = [];
const serve = async (dir, port) => {
  // ふさがっていたら次のポートを使う（ほかのリポジトリのセッションと同時に動かすため。XR-010・HAR-023）
  const srv = await serveFree({ servedir: join(dir, 'web'), host: '127.0.0.1', port });
  servers.push(srv.ctx);
  return srv;
};
const before = await serve(BEFORE, PORT);
const after = await serve(AFTER, PORT + 1);
const browser = await chromium.launch();

const articles = readdirSync(join(AFTER, 'web/samples/articles')).filter(f => f.endsWith('.json') && !f.includes('.en.') && !SKIP.has(f)).sort();
const samples = await (async () => {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${after.port}/`, { waitUntil: 'networkidle' });
  const vals = await page.locator('#sample-select option').evaluateAll(os => os.filter(o => o.value && !o.disabled).map(o => o.value));
  await page.close();
  return vals;
})();

const targets = [
  ...samples.map(s => ({ label: `sample:${s}`, path: '/', select: s })),
  ...articles.map(a => ({ label: `article:${a}`, path: `/?code=samples/articles/${a}`, select: null })),
];
let changed = 0, total = 0, unsettled = 0;
for (const { label, path, select } of targets) {
  const a = await captureScenes(browser, `http://127.0.0.1:${before.port}${path}`, { select });
  const b = await captureScenes(browser, `http://127.0.0.1:${after.port}${path}`, { select });
  unsettled += a.unsettled + b.unsettled;
  total += Object.keys(b.record).length;
  const d = compareRecords(a.record, b.record);
  if (d) changed++;
  console.log(`${d ? '✗' : '✓'} ${label}${d ? `：${d} 件が違う` : ''}${b.record.pageerrors ? `（ブラウザのエラー：${b.record.pageerrors.split('\n')[0]}）` : ''}`);
}
if (unsettled) console.log(`（表示が落ち着かないまま取り込んだ場面：${unsettled}）`);
console.log(`\n${samples.length} サンプル・${articles.length} 記事、${total} 件を比べた：${changed ? `${changed} 本で違いがある` : 'すべて同じ'}`);
await browser.close();
for (const ctx of servers) await ctx.dispose();
process.exit(changed ? 1 : 0);
