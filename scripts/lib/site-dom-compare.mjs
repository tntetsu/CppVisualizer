/**
 * site-dom-compare.mjs — 言語のサイト（Java 版・Python 版）を、JSVisualizer の 2 つの版（変更前・変更後）でビルドし、
 * 全サンプル × 5 時点 × 全タブの表示を比べる（取り込み・正規化・比べ方は dom-capture.mjs）。
 * scripts/check-siblings.mjs から使う（CppVisualizer の Phase 1 で作り、HAR-004 でリポジトリに置いた）。
 *
 *   node scripts/lib/site-dom-compare.mjs <サイトのリポジトリ> <変更前の JSVisualizer> <port> [サイトの名前]
 *
 * サイトの名前（GoVisualizer で足した）：1 つのリポジトリに複数のサイトがあるとき（CppVisualizer の C 版 'c'・C++ 版 'cpp'）、
 * build.mjs の SITES から選ぶ。そのサイトの出力先を配信し、そのサイトのサンプルを比べる。省くと web/ と readSamples() の既定
 *
 * 変更後の側は、サイトの node_modules/js-visualizer（../JSVisualizer-multilang）。変更前の側は、サイトの HEAD の
 * 一時的な作業ツリーで、node_modules の js-visualizer だけを差し替えてビルドする。終了コード：同じなら 0、違えば 1
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { captureScenes, compareRecords } from './dom-capture.mjs';
import { serveFree } from './serve-free.mjs';

const SITE = resolve(process.argv[2]);
const JSV_BASE = resolve(process.argv[3]);
const PORT = Number(process.argv[4] ?? 8140);
const SITE_ID = process.argv[5] ?? null;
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
// サンプルの名前と、配信するディレクトリ（リポジトリからの相対）
const pick = SITE_ID ? `const s = m.SITES.find(x => x.id === ${JSON.stringify(SITE_ID)}); if (!s) throw new Error('サイト ${SITE_ID} がない');` : 'const s = undefined;';
const { ids, web } = JSON.parse(execFileSync('node', ['-e', `import("./scripts/build.mjs").then(m => { ${pick} console.log(JSON.stringify({ ids: m.readSamples(s).samples.map(x => x.id), web: s ? require('node:path').relative(process.cwd(), s.out) || '.' : 'web' })); })`], { cwd: SITE }).toString());
// 配信のサーバー（esbuild）は、抜ける前に必ず止める。止めずに process.exit すると esbuild のプロセスが残り、ポートと
// 標準出力のパイプを握ったままになる（npm run test:dom | tail が終わらない・次の実行がポートを使えない。HAR-017）
const servers = [];
const serve = async (dir, port) => {
  // ふさがっていたら次のポートを使う（ほかのリポジトリのセッションと同時に動かすため。XR-010・HAR-023）
  const srv = await serveFree({ servedir: join(dir, web), host: '127.0.0.1', port });
  servers.push(srv.ctx);
  return srv;
};
const before = await serve(baseDir, PORT);
const after = await serve(SITE, PORT + 1);
const browser = await chromium.launch();

/** 1 本のサンプルの、全位置 × 全タブの表示を記録する（dom-capture.mjs。表示が落ち着くまで待つ。HAR-015） */
let unsettled = 0;
async function capture(port, id) {
  const r = await captureScenes(browser, `http://127.0.0.1:${port}/?code=/samples/${id}.json`);
  unsettled += r.unsettled;
  return r.record;
}

let changed = 0, total = 0;
for (const id of ids) {
  const [a, b] = [await capture(before.port, id), await capture(after.port, id)];
  total += Object.keys(b).length;
  const d = compareRecords(a, b);
  if (d) changed++;
  console.log(`${d ? '✗' : '✓'} ${id}${d ? `：${d} 件が違う` : ''}${b.pageerrors ? `（ブラウザのエラー：${b.pageerrors.split('\n')[0]}）` : ''}`);
}
if (unsettled) console.log(`（表示が落ち着かないまま取り込んだ場面：${unsettled}）`);
console.log(`\n${ids.length} 本・${total} 件を比べた：${changed ? `${changed} 本で違いがある` : 'すべて同じ'}`);
await browser.close();
for (const ctx of servers) await ctx.dispose();
process.exit(changed ? 1 : 0);
