/**
 * check-siblings.mjs — 画面（JSVisualizer の作業ブランチ）を変えたとき・タグを付ける前に、ほかの言語の画面が前のタグと比べてどう変わったかを確かめる
 * （docs/harness-plan.md 1-3・3-5、HAR-004・015・039）
 *
 *   node scripts/check-siblings.mjs [--base <タグ・コミット>] [--all | --only js,py,java,c,cpp,go] [--accept <言語>=<理由> …]
 *
 * 比べる相手（既定は、作業ブランチの最新の multilang-* のタグ）を一時的な作業ツリーにし、今の作業ツリーと、題材の全部 × 5 時点 × 全タブを比べる：
 * - JS 版：組み込みサンプル・記事の題材。**相手は相手の package.json の build:interp で作ったエンジン、今は今の build:interp のエンジン**
 *   （以前は相手にも今のエンジンを入れていたので、エンジンを置き換えた違いが見えなかった。HAR-039）。前のタグにないサンプルは比べず、
 *   今の画面でページのエラーがないことだけを確かめる
 * - Python 版・Java 版・C 版・C++ 版・Go 版：各サイトの HEAD を、相手の画面と今の画面でビルドし、全サンプルを比べる
 * どの言語と比べるか（HAR-015）：既定は、JS 版と、変更したファイルがその言語だけの機能を使う言語（scripts/lib/sibling-select.mjs）。--all ですべて。
 *
 * **認めた違いの一覧**（scripts/siblings-accepted.json。判定は scripts/lib/siblings.mjs。HAR-039、JSInterpreter の HAR-005 を写し戻した。台帳 XR-038）：
 * 違いがあっても、すべてが一覧に載っていれば通す。一覧は場面ごとの前と後の表示のハッシュなので、認めた違いに別の変化が混ざれば通らない。
 * 人が違いを読んで意図したものと確かめたら、--accept <言語>=<理由（ADR・D-番号）> で、その言語の今の違いを一覧に入れる（その回は印を書かない）。
 *
 * **印（.harness/siblings.json）は、6 つすべてを比べ、認めていない違いがなく、比べている間に画面・エンジンのソースと一覧が変わらなかったときだけ書く**（HAR-004）。
 * 画面の作業ブランチにタグを付ける前に、hook（.claude/hooks/commit-gate.py）がこの印を照らし合わせる。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';
import { hashOf, writeStamp } from './harness-stamp.mjs';
import { captureScenes } from './lib/dom-capture.mjs';
import { serveFree } from './lib/serve-free.mjs';
import { distinctiveFeatures, selectSiblings } from './lib/sibling-select.mjs';
import { acceptAll, addedOk, diffScenes, judge, parseArgs, splitSamples, staleSiblingDirs } from './lib/siblings.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const PROJECTS = resolve(ROOT, '..');
const JSV = join(PROJECTS, 'JSVisualizer-multilang');
const ACCEPTED = join(ROOT, 'scripts/siblings-accepted.json');
const LANGS = ['js', 'py', 'java', 'c', 'cpp', 'go'];
/** 言語のサイト：リポジトリ・build.mjs の SITES の名前（null は既定のサイト）・言語プロファイル（比べる言語を選ぶため） */
const SITES = {
  py: { repo: join(PROJECTS, 'PyVisualizer'), id: null, profile: 'src/lang/python.js' },
  java: { repo: join(PROJECTS, 'JavaVisualizer'), id: null, profile: 'src/lang/java.js' },
  c: { repo: ROOT, id: 'c', profile: 'src/lang/c.js' },
  cpp: { repo: ROOT, id: 'cpp', profile: 'src/lang/cpp.js' },
  go: { repo: join(PROJECTS, 'GoVisualizer'), id: 'go', profile: 'src/lang/go.js' },
};
// JS の題材から除くもの（HAR-015）：12-list-bug は上限（50,000 ステップ）まで回る無限ループで、全タブの描画に非常に時間がかかる。
// 06-power-nobase は止まらない再帰で、ブラウザの JS のスタックがあふれた所で止まるので、止まるまでのステップ数が実行ごとに変わる
const JS_SKIP = new Set(['12-list-bug.json', '06-power-nobase.json']);

const opts = parseArgs(process.argv.slice(2), LANGS);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const BASE = opts.base ?? git(JSV, 'describe', '--tags', '--abbrev=0', '--match', 'multilang-*', 'HEAD');
const hashAtStart = hashOf('siblings');
console.log(`比べる相手：${BASE}（${git(JSV, 'rev-parse', '--short', BASE)}）。今の画面・エンジンのソースと一覧：${hashAtStart.slice(0, 12)}`);

// どの言語と比べるか（HAR-015）
const ONLY = (() => {
  if (opts.all) return LANGS;
  if (opts.only) return opts.only;
  const changedPaths = [
    ...git(JSV, 'diff', '--name-only', BASE, '--', 'src', 'web/index.html').split('\n'),
    ...git(JSV, 'ls-files', '-o', '--exclude-standard', '--', 'src').split('\n'),
  ].filter(Boolean);
  const changed = changedPaths.filter(p => existsSync(join(JSV, p))).map(p => ({ path: p, text: readFileSync(join(JSV, p), 'utf8') }));
  const idx = readFileSync(join(JSV, 'src/lang/index.js'), 'utf8');
  const js = readFileSync(join(JSV, 'src/lang/javascript.js'), 'utf8');
  const features = Object.fromEntries(Object.entries(SITES).map(([l, s]) => [l, distinctiveFeatures(idx, readFileSync(join(s.repo, s.profile), 'utf8'), js)]));
  const { langs, reasons } = selectSiblings(changed, features);
  console.log(`比べる言語：${LANGS.filter(l => langs.has(l)).join('・')}（${reasons.join('、')}）。すべてと比べるなら --all`);
  return LANGS.filter(l => langs.has(l));
})();

// 片付け（作業ツリー・配信のサーバー）は、抜けるときに必ず行う（HAR-017・037）
const cleanups = [];
process.on('exit', () => { for (const f of cleanups.reverse()) try { f(); } catch { /* 消えていてもよい */ } });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
// 前の回が SIGKILL で止められて残した作業ツリー・ディレクトリを片付ける（HAR-042。作業ツリーは兄弟のリポジトリにも作るので、それぞれを見る）
{
  const repos = [JSV, ...new Set(Object.values(SITES).map(s => s.repo))].filter(existsSync);
  const listed = new Map();   // 作業ツリーの場所 → 登録しているリポジトリ
  for (const repo of repos) for (const m of git(repo, 'worktree', 'list', '--porcelain').matchAll(/^worktree (.+)$/gm)) listed.set(m[1], repo);
  const inTmp = readdirSync(tmpdir()).filter(n => n.startsWith('cppv-siblings-')).map(n => join(tmpdir(), n));
  const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  const ageMs = (dir) => { try { return Date.now() - statSync(dir).mtimeMs; } catch { return Infinity; } };
  const stale = staleSiblingDirs([...listed.keys(), ...inTmp], isAlive, ageMs);
  for (const dir of stale) {
    try { git(listed.get(dir) ?? ROOT, 'worktree', 'remove', '--force', dir); } catch { rmSync(dir, { recursive: true, force: true }); }
  }
  for (const repo of repos) git(repo, 'worktree', 'prune');
  if (stale.length) console.log(`前の回が残した作業ツリーを ${stale.length} 個片付けた（${stale.join('・')}）`);
}
const worktree = (repo, ref) => {
  const dir = mkdtempSync(join(tmpdir(), `cppv-siblings-${process.pid}-`));
  git(repo, 'worktree', 'add', '--detach', dir, ref);
  cleanups.push(() => git(repo, 'worktree', 'remove', '--force', dir));
  return dir;
};
const servers = [];
const serve = async (servedir, port) => {
  const srv = await serveFree({ servedir, host: '127.0.0.1', port });
  servers.push(srv.ctx);
  return srv;
};
const esbuild = join(JSV, 'node_modules/.bin/esbuild');

/** package.json の build:interp（esbuild <入口> …）を、画面の作業ブランチの場所から読んだ入口で、dir の中に作る */
function buildInterp(dir) {
  const script = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts['build:interp'];
  const [, entry, ...rest] = script.split(/\s+/);
  execFileSync(esbuild, [resolve(JSV, entry), ...rest, '--log-level=warning'], { cwd: dir, stdio: 'inherit' });
}

// 画面の比べる相手（JS はそのまま配信し、ほかの言語はそこからビルドする）
const jsvBase = worktree(JSV, BASE);
symlinkSync(join(JSV, 'node_modules'), join(jsvBase, 'node_modules'));
const browser = await chromium.launch();

/** 1 つの題材を両方で取り込み、違う場面を返す */
async function compareOne(urlA, urlB, select) {
  const a = await captureScenes(browser, urlA, { select });
  const b = await captureScenes(browser, urlB, { select });
  return { diffs: diffScenes(a.record, b.record), unsettled: a.unsettled + b.unsettled, a: a.record, b: b.record };
}

/** 違う場面の、最初に違う所の前後（読んで、意図した違いかを決めるため） */
function excerpt(scene, a, b) {
  const x = a[scene] ?? '（なし）', y = b[scene] ?? '（なし）';
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  return `    ${scene}\n      前: …${x.slice(Math.max(0, i - 80), i + 120)}\n      後: …${y.slice(Math.max(0, i - 80), i + 120)}`;
}

/** JS：相手は相手の build:interp のエンジン、今は今の build:interp のエンジン */
async function jsTargets() {
  for (const dir of [jsvBase, JSV]) {
    buildInterp(dir);
    execFileSync(esbuild, ['src/app.js', '--bundle', '--format=esm', '--outfile=web/app.bundle.js', '--log-level=warning'], { cwd: dir, stdio: 'inherit' });
  }
  const before = await serve(join(jsvBase, 'web'), 8131);
  const after = await serve(join(JSV, 'web'), 8133);
  const sampleList = async (port) => {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
    const list = await page.locator('#sample-select option').evaluateAll(os => os.filter(o => o.value && !o.disabled).map(o => o.value));
    await page.close();
    return list;
  };
  // 前のタグにないサンプル（新しく足したもの）は、前の画面で選べないので比べず、今の画面だけで確かめる
  const { both: samples, added } = splitSamples(await sampleList(after.port), await sampleList(before.port));
  const articles = readdirSync(join(JSV, 'web/samples/articles')).filter(f => f.endsWith('.json') && !f.includes('.en.') && !JS_SKIP.has(f)).sort();
  return [
    ...samples.map(s => ({ label: `sample:${s}`, a: `http://127.0.0.1:${before.port}/`, b: `http://127.0.0.1:${after.port}/`, select: s })),
    ...added.map(s => ({ label: `sample:${s}`, a: null, b: `http://127.0.0.1:${after.port}/`, select: s, added: true })),
    ...articles.map(f => ({ label: `article:${f}`, a: `http://127.0.0.1:${before.port}/?code=samples/articles/${f}`, b: `http://127.0.0.1:${after.port}/?code=samples/articles/${f}`, select: null })),
  ];
}

/** ほかの言語：サイトの HEAD を、相手の画面（node_modules の js-visualizer だけ差し替え）と今の画面でビルドする */
const builtSites = new Map();
async function siteTargets(lang, port) {
  const { repo, id } = SITES[lang];
  if (!builtSites.has(repo)) {
    const base = worktree(repo, 'HEAD');
    mkdirSync(join(base, 'node_modules'));
    for (const e of readdirSync(join(repo, 'node_modules'))) {
      symlinkSync(e === 'js-visualizer' ? jsvBase : resolve(join(repo, 'node_modules', e)), join(base, 'node_modules', e));
    }
    for (const dir of [base, repo]) execFileSync('node', ['scripts/build.mjs'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    builtSites.set(repo, base);
  }
  const base = builtSites.get(repo);
  const pick = id ? `const s = m.SITES.find(x => x.id === ${JSON.stringify(id)}); if (!s) throw new Error('サイト ${id} がない');` : 'const s = undefined;';
  const { ids, web } = JSON.parse(execFileSync('node', ['-e', `import("./scripts/build.mjs").then(m => { ${pick} console.log(JSON.stringify({ ids: m.readSamples(s).samples.map(x => x.id), web: s ? require('node:path').relative(process.cwd(), s.out) || '.' : 'web' })); })`], { cwd: repo }).toString());
  const before = await serve(join(base, web), port);
  const after = await serve(join(repo, web), port + 1);
  return ids.map(s => ({ label: s, a: `http://127.0.0.1:${before.port}/?code=/samples/${s}.json`, b: `http://127.0.0.1:${after.port}/?code=/samples/${s}.json`, select: null }));
}

let accepted = existsSync(ACCEPTED) ? JSON.parse(readFileSync(ACCEPTED, 'utf8')) : null;
const results = [];
let unsettled = 0;
// 言語ごとに並べて流す（C と C++ は同じリポジトリのビルドを使うので、続けて流す）
const groups = [['js'], ['py'], ['java'], ['c', 'cpp'], ['go']].map(g => g.filter(l => ONLY.includes(l))).filter(g => g.length);
await Promise.all(groups.map(async (group, gi) => {
  for (const lang of group) {
    const targets = lang === 'js' ? await jsTargets() : await siteTargets(lang, 8140 + gi * 10);
    let changed = 0, bad = 0, fresh = 0;
    for (const t of targets) {
      const key = `${lang}|${t.label}`;
      if (t.added) {
        const r = await captureScenes(browser, t.b, { select: t.select });
        unsettled += r.unsettled;
        fresh++;
        if (!addedOk(r.record)) { bad++; console.log(`✗ ${key}：新しい題材（前のタグにない）でページのエラー：${r.record.pageerrors.slice(0, 200)}`); }
        continue;
      }
      const r = await compareOne(t.a, t.b, t.select);
      unsettled += r.unsettled;
      if (opts.accept[lang] !== undefined) accepted = acceptAll(accepted, BASE, key, r.diffs, opts.accept[lang]);
      const j = judge(key, r.diffs, accepted, BASE);
      if (r.diffs.length) changed++;
      if (j.unaccepted.length) {
        bad++;
        console.log(`✗ ${key}：認めていない違い ${j.unaccepted.length} 場面（${j.unaccepted.slice(0, 4).map(d => d.scene).join('・')}${j.unaccepted.length > 4 ? ' …' : ''}）`);
        console.log(excerpt(j.unaccepted[0].scene, r.a, r.b));
      }
    }
    const line = `${lang}：${targets.length} 本・違う ${changed} 本（認めていない違い ${bad} 本）${fresh ? `・新しい題材 ${fresh} 本（前のタグにない。今の画面だけで確かめた）` : ''}`;
    console.log(`${bad ? '✗' : '✓'} ${line}`);
    results.push({ lang, line, bad });
  }
}));
await browser.close();
for (const ctx of servers) await ctx.dispose();

if (unsettled) console.log(`（表示が落ち着かないまま取り込んだ場面：${unsettled}）`);
if (Object.keys(opts.accept).length) {
  // 一覧を書き換えた回は印を書かない（一覧も印の対象。流し直して、一覧どおりかを確かめてから印を書く）
  writeFileSync(ACCEPTED, `${JSON.stringify(accepted, null, 1)}\n`);
  console.log(`認めた違いの一覧を書いた（${relative(ROOT, ACCEPTED)}）。一覧の理由と違いの中身を確かめ、--all で流し直して印を書く`);
  process.exit(results.some(r => r.bad) ? 1 : 0);
}
if (hashOf('siblings') !== hashAtStart) {
  console.log('✗ 比べている途中で、画面・エンジンのソースか一覧が変わった（HAR-004）。確かめていないものがあるので、もう一度流す');
  process.exit(1);
}
if (results.some(r => r.bad)) {
  console.log('✗ 認めていない違いがある。違いを読み、意図したものなら、どの言語の何が変わったかを ADR に書き、理由を付けて --accept <言語>=<理由> で一覧に入れる。誤りなら直す');
  process.exit(1);
}
if (ONLY.length !== LANGS.length) {
  console.log('（選んだ言語だけを比べたので、印は書かない。タグを付ける前は --all で流す）');
  process.exit(0);
}
writeStamp('siblings', { base: BASE, results: results.map(r => r.line) }, hashAtStart);
console.log('印を書いた（.harness/siblings.json）。画面の作業ブランチにタグを付けられる');
