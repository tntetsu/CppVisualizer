/**
 * capture-dom.mjs — C 版・C++ 版の画面の表示を、変更の前と後で比べる（画面の回帰テスト）
 *
 * 比べる相手（既定は最後のコミット HEAD）を一時的な作業ツリー（git worktree）にビルドし、今の作業中のソースのビルドと並べて、
 * 全サンプル × ステップの位置（最初・「人」で 5 回・式で 3 回・「人」でさらに 15 回・最後）× 全タブの、
 * ビューの HTML・コード表示・ステップの表示・エラー表示・コンソールを比べる。
 *
 *   node scripts/capture-dom.mjs                         HEAD と、今の作業中のソースを比べる（npm run test:dom）
 *   node scripts/capture-dom.mjs --base <コミット・タグ>   比べる相手を変える（例：--base HEAD~3）
 *   node scripts/capture-dom.mjs --only 05_bubble_sort,cpp:33_class   一部のサンプルだけ（C++ 版は cpp: を付ける）
 *   node scripts/capture-dom.mjs --perturb              今の側だけ文字の幅をわざと変える（正規化がレイアウトの違いを吸収できるかの確認用）
 *   node scripts/capture-dom.mjs --no-cache             比べる相手の記録のキャッシュを使わない（lib/dom-cache.mjs。HAR-024）
 *
 * 表示を意図して変えたときは、出てきた違いが意図どおりかを読んで確かめる（違いがあれば終了コード 1）。
 * 矢印・図の座標や幅（px）は、文字の幅で変わるので、比べる前に取り除く（normalize）。何が・どの順に・どんな文字・
 * どの class で表示されるかを比べ、どこに描かれるかは比べない。
 * 基準をファイルとして置かないのは、全サンプルで 35 MB ほどになり、表示を変えるたびに git の履歴が大きくなるため。
 * タブを切り替えたら、表示が落ち着くまで待ってから取り込む（lib/dom-capture.mjs。HAR-015）。npm test には入れていない。
 * 比べる相手の記録は、リポジトリの外（~/.cache/cppvisualizer/test-dom/）に置いて再利用する。全サンプルの記録がそろっていれば、
 * 比べる相手の作業ツリーを作ってビルドすることも省く（lib/dom-cache.mjs。HAR-024）
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { SITES, build } from './build.mjs';
import { hashOf, writeStamp } from './harness-stamp.mjs';
import { captureScenes, compareRecords, normalize } from './lib/dom-capture.mjs';
import { serveFree } from './lib/serve-free.mjs';
import { openCache } from './lib/dom-cache.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const BASE = arg('--base') ?? 'HEAD';
const ONLY = arg('--only') ? new Set(arg('--only').split(',')) : null;
const PERTURB = process.argv.includes('--perturb');
const cache = openCache(ROOT, BASE, { disabled: process.argv.includes('--no-cache') });

export { normalize };

// ── 比べる相手のビルド（一時的な作業ツリー。キャッシュにない記録があるときだけ。HAR-024） ─────────────

const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
let baseDir = null;
/** 比べる相手を一時的な作業ツリーにビルドし、サイトごとのサンプルと開く場所を返す */
function buildBase() {
  baseDir = mkdtempSync(join(tmpdir(), 'cppvisualizer-dom-base-'));
  console.log(`比べる相手：${BASE}（${git('rev-parse', '--short', BASE)}）をビルドしています…`);
  git('worktree', 'add', '--detach', baseDir, BASE);
  process.on('exit', () => { try { git('worktree', 'remove', '--force', baseDir); } catch { rmSync(baseDir, { recursive: true, force: true }); } });
  symlinkSync(join(ROOT, 'node_modules'), join(baseDir, 'node_modules'));
  try {
    execFileSync('node', ['scripts/build.mjs'], { cwd: baseDir, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch {
    // 画面（../JSVisualizer-multilang）は作業ツリーのまま読むので、画面の側が変わると、比べる相手の古いビルドの道具では
    // ビルドできないことがある（JS のエンジンの代わりに出す名前が足りない、など）。そのときだけ、今のビルドの道具でビルドし直す。
    // エンジン・言語プロファイル・サンプルは比べる相手のまま
    console.log(`比べる相手の scripts/build.mjs ではビルドできないので、今の scripts/build.mjs でビルドします`);
    cpSync(join(ROOT, 'scripts/build.mjs'), join(baseDir, 'scripts/build.mjs'));
    execFileSync('node', ['scripts/build.mjs'], { cwd: baseDir, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  // 比べる相手のサイトごとの、サンプルと開く場所（サイトの出力先の web/ からの道。C++ 版は Phase 5d で cpp/ から直下に移した）
  return JSON.parse(execFileSync('node', ['-e', `import("./scripts/build.mjs").then(m => console.log(JSON.stringify(Object.fromEntries(
    (m.SITES ?? [undefined]).map(s => [s?.id ?? 'c', { path: s ? require('node:path').relative(process.cwd() + '/web', s.out) : 'c', ids: m.readSamples(s).samples.map(x => x.id) }])))))`], { cwd: baseDir }).toString());
}
let baseSites = cache.getSites();
if (baseSites) console.log(`比べる相手：${BASE}（${git('rev-parse', '--short', BASE)}）の記録はキャッシュから使います（${cache.dir}）`);
else { baseSites = buildBase(); cache.putSites(baseSites); }

console.log('今の作業中のソースをビルドしています…');
const codes = await build();
// 配信のサーバー（esbuild）は、抜ける前に必ず止める。止めずに process.exit すると esbuild のプロセスが残り、ポートと
// 標準出力のパイプを握ったままになる（npm run test:dom | tail が終わらない・次の実行がポートを使えない。HAR-017）
const servers = [];
const serve = async (dir, port) => {
  // ふさがっていたら次のポートを使う（ほかのリポジトリのセッションと同時に動かすため。XR-010・HAR-023）
  const srv = await serveFree({ servedir: join(dir, 'web'), host: '127.0.0.1', port });
  servers.push(srv.ctx);
  return srv;
};
let before = null;   // 比べる相手の配信は、キャッシュにない記録を撮るときに始める
const startBase = async () => {
  if (!baseDir) baseSites = buildBase();
  before ??= await serve(baseDir, Number(process.env.PORT ?? 8129));
  return before;
};
const after = await serve(ROOT, Number(process.env.PORT ?? 8129) + 1);
const browser = await chromium.launch();

/** 1 本のサンプルの、全位置 × 全タブの表示を記録する（lib/dom-capture.mjs。表示が落ち着くまで待つ。HAR-015） */
let unsettled = 0;
async function capture(port, path, id, perturb) {
  const r = await captureScenes(browser, `http://127.0.0.1:${port}/${path ? `${path}/` : ''}?code=samples/${id}.json`, { perturb });
  unsettled += r.unsettled;
  return r;
}
/** 比べる相手の記録：キャッシュにあればそれを、なければ撮ってキャッシュに置く（落ち着かないまま撮ったものは置かない） */
let fromCache = 0;
async function baseRecord(label, path, id) {
  const hit = cache.get(label);
  if (hit) { fromCache++; return hit; }
  const srv = await startBase();
  const r = await capture(srv.port, path, id, false);
  if (!r.unsettled) cache.put(label, r.record);
  return r.record;
}
const compare = (id, a, b) => compareRecords(a, b);

// 比べるもの：サイトごとの全サンプル。名前は C 版がサンプルの名前のまま、C++ 版は cpp: を付ける
const items = SITES.flatMap(site => codes[site.id].map(c => ({ site, id: c.id, label: site.id === 'c' ? c.id : `${site.id}:${c.id}` })))
  .filter(it => !ONLY || ONLY.has(it.label));
const hashAtStart = hashOf('test-dom');   // 確かめるソース（途中で変わったら印を書かない。HAR-004）
let changed = 0, added = 0, total = 0;
for (const { site, id, label } of items) {
  const base = baseSites[site.id];
  if (!base?.ids.includes(id)) { added++; console.log(`+ ${label}：新しいサンプル（比べる相手がない）`); continue; }
  const a = await baseRecord(label, base.path, id);
  const b = (await capture(after.port, relative(join(ROOT, 'web'), site.out), id, PERTURB)).record;
  total += Object.keys(b).length;
  const d = compare(label, a, b);
  if (d) changed++;
  console.log(`${d ? '✗' : '✓'} ${label}${d ? `：${d} 件が違う` : ''}${b.pageerrors ? `（ブラウザのエラー：${b.pageerrors.split('\n')[0]}）` : ''}`);
}
await browser.close();
// 全サンプルを比べたら、確かめたソースの印を書く（違いの数も残す。コミットの前に hook が照らし合わせる）
if (!ONLY && !PERTURB && BASE === 'HEAD') {
  if (hashOf('test-dom') === hashAtStart) {
    writeStamp('test-dom', { changedSamples: changed, compared: items.length - added, records: total }, hashAtStart);
    console.log('印を書いた（.harness/test-dom.json）');
  } else {
    console.log('確かめている途中でソースが変わったので、印は書かない（もう一度流す）');
  }
}
if (unsettled) console.log(`（表示が落ち着かないまま取り込んだ場面：${unsettled}）`);
if (fromCache) console.log(`（比べる相手の記録 ${fromCache} 本はキャッシュから使った。--no-cache で撮り直す）`);
cache.finish();
console.log(changed ? `${items.length - added} 本のうち ${changed} 本で表示が変わった（意図した変更かを確かめる）` : `${items.length - added} 本・${total} 件の表示がすべて変更前と同じ${added ? `（新しいサンプル ${added} 本は比べていない）` : ''}`);
for (const ctx of servers) await ctx.dispose();
process.exit(changed ? 1 : 0);
