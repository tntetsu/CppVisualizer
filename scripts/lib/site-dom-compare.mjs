/**
 * site-dom-compare.mjs — 言語のサイト（Java 版・Python 版）を、JSVisualizer の 2 つの版（変更前・変更後）でビルドし、
 * 全サンプル × 5 時点 × 全タブの表示を比べる（JavaVisualizer の capture-dom.mjs の記録と正規化を使う）。
 * scripts/check-siblings.mjs から使う（CppVisualizer の Phase 1 で作り、HAR-004 でリポジトリに置いた）。
 *
 *   node scripts/lib/site-dom-compare.mjs <サイトのリポジトリ> <変更前の JSVisualizer> <port>
 *
 * 変更後の側は、サイトの node_modules/js-visualizer（../JSVisualizer-multilang）。変更前の側は、サイトの HEAD の
 * 一時的な作業ツリーで、node_modules の js-visualizer だけを差し替えてビルドする。終了コード：同じなら 0、違えば 1
 */
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SITE = resolve(process.argv[2]);
const JSV_BASE = resolve(process.argv[3]);
const PORT = Number(process.argv[4] ?? 8140);
const ONLY = null, PERTURB = false;
const WAIT = Number(process.env.TAB_WAIT ?? 60);
export function normalize(html) {
  return html
    .replace(/\s(d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|viewBox|points|transform|stroke-dasharray)="[^"]*"/g, '')
    .replace(/(left|top|right|bottom|width|height|min-width|max-width|min-height|max-height|flex-basis|transform)\s*:\s*[^;"]*;?/g, '')
    .replace(/(-?\d+(\.\d+)?)px/g, 'Npx')
    .replace(/\sstyle="\s*"/g, '');
}


// 変更前の JSVisualizer でビルドする作業ツリー（node_modules は js-visualizer だけ差し替えたリンクの集まり）
const baseDir = mkdtempSync(join(tmpdir(), 'site-dom-base-'));
execFileSync('git', ['worktree', 'add', '--detach', baseDir, 'HEAD'], { cwd: SITE, stdio: 'ignore' });
process.on('exit', () => { try { execFileSync('git', ['worktree', 'remove', '--force', baseDir], { cwd: SITE, stdio: 'ignore' }); } catch {} });
mkdirSync(join(baseDir, 'node_modules'));
for (const e of readdirSync(join(SITE, 'node_modules'))) {
  const to = e === 'js-visualizer' ? JSV_BASE : resolve(join(SITE, 'node_modules', e));
  symlinkSync(to, join(baseDir, 'node_modules', e));
}
console.log('ビルド（変更前・変更後）…');
execFileSync('node', ['scripts/build.mjs'], { cwd: baseDir, stdio: ['ignore', 'ignore', 'inherit'] });
execFileSync('node', ['scripts/build.mjs'], { cwd: SITE, stdio: ['ignore', 'ignore', 'inherit'] });
const ids = JSON.parse(execFileSync('node', ['-e', 'import("./scripts/build.mjs").then(m => console.log(JSON.stringify(m.readSamples().samples.map(s => s.id))))'], { cwd: SITE }).toString());
const serve = async (dir, port) => (await esbuild.context({})).serve({ servedir: join(dir, 'web'), host: '127.0.0.1', port });
const before = await serve(baseDir, PORT);
const after = await serve(SITE, PORT + 1);
const browser = await chromium.launch();

/** 1 本のサンプルの、全位置 × 全タブの表示を記録する */
async function capture(port, id, perturb) {
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'ja-JP' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/?code=/samples/${id}.json`, { waitUntil: 'networkidle' });
  if (perturb) await page.addStyleTag({ content: '* { letter-spacing: 0.7px !important; }' });
  // クリックは DOM の click() で行う（ツールチップなどが重なっても止まらないように）
  const domClick = (sel) => page.evaluate((q) => document.querySelector(q)?.click(), sel);
  await domClick('#btn-run');
  await page.waitForTimeout(300);
  const tabs = await page.locator('#view-tabs [data-view]').evaluateAll(els => els.map(e => e.dataset.view));
  const click = async (sel, n = 1) => {
    for (let i = 0; i < n; i++) {
      if (!(await page.locator(sel).isEnabled())) break;
      await domClick(sel);
    }
  };
  const positions = [
    ['start', async () => {}],
    ['human5', async () => click('#btn-human-forward', 5)],
    ['expr3', async () => click('#btn-expr-forward', 3)],
    ['human20', async () => click('#btn-human-forward', 15)],
    ['end', async () => click('#btn-end')],
  ];
  const out = {};
  for (const [pos, act] of positions) {
    await act();
    for (const t of tabs) {
      await domClick(`#view-tabs [data-view="${t}"]`);
      await page.waitForTimeout(WAIT);
      const s = await page.evaluate(() => ({
        view: document.querySelector('#view-container')?.innerHTML ?? '',
        console: document.querySelector('#console-panel')?.innerText ?? '',
        counter: document.querySelector('#step-counter')?.textContent ?? '',
        error: document.querySelector('#error-msg')?.hidden ? '' : document.querySelector('#error-msg')?.innerText ?? '',
        code: document.querySelector('#code-display')?.innerHTML ?? '',
      }));
      out[`${pos}|${t}`] = normalize(s.view);
      out[`${pos}|code`] = normalize(s.code);   // コード表示はタブで変わらないので、位置ごとに 1 つ
      out[`${pos}|status`] = `ステップ ${s.counter} / エラー ${s.error} / コンソール ${s.console}`;
    }
  }
  out.pageerrors = errors.join('\n');
  await context.close();
  return out;
}

/** 違う所を表示する（最初の 3 件）。違いの数を返す */
function compare(id, a, b) {
  let diff = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] === b[k]) continue;
    diff++;
    if (diff <= 3) {
      const x = a[k] ?? '（なし）', y = b[k] ?? '（なし）';
      let i = 0; while (i < x.length && x[i] === y[i]) i++;
      console.log(`    ${k}\n      前: …${x.slice(Math.max(0, i - 80), i + 120)}\n      後: …${y.slice(Math.max(0, i - 80), i + 120)}`);
    }
  }
  return diff;
}

let changed = 0, total = 0;
for (const id of ids) {
  const a = await capture(before.port, id, false);
  const b = await capture(after.port, id, false);
  total += Object.keys(b).length;
  const d = compare(id, a, b);
  if (d) changed++;
  console.log(`${d ? '✗' : '✓'} ${id}${d ? `：${d} 件が違う` : ''}${b.pageerrors ? `（ブラウザのエラー：${b.pageerrors.split('\n')[0]}）` : ''}`);
}
console.log(`\n${ids.length} 本・${total} 件を比べた：${changed ? `${changed} 本で違いがある` : 'すべて同じ'}`);
await browser.close();
process.exit(changed ? 1 : 0);
