/**
 * check-siblings.mjs — 画面（JSVisualizer の作業ブランチ）を変えたとき、JS 版・Python 版・Java 版の画面が変わらないことを確かめる
 * （docs/harness-plan.md 1-3・3-5、HAR-004）
 *
 *   node scripts/check-siblings.mjs [--base <タグ・コミット>] [--only js,py,java]
 *
 * 比べる相手（既定は、作業ブランチの最新の multilang-* のタグ）を一時的な作業ツリーにビルドし、今の作業ツリーと比べる：
 * - JS 版：組み込みサンプル・記事の題材の全部 × 5 時点 × 全タブ（PyVisualizer の scripts/capture-js-dom.mjs を 2 回と、その比較）
 * - Python 版・Java 版：各サイトを、変更前と変更後の画面でビルドし、全サンプル × 5 時点 × 全タブ（scripts/lib/site-dom-compare.mjs）
 * タブを切り替えて 600 ms 待って記録する（遅延描画のため）。4 つを並べて動かし、1 時間ほどかかる。
 *
 * **始まりと終わりで、画面のソースの中身のハッシュを比べる**。途中でソースが変わったら、確かめていないものを
 * 確かめたことにしないよう失敗にする（HAR-004）。すべて同じなら、印（.harness/siblings.json）を書く。
 * 画面の作業ブランチにタグを付ける前に、hook（.claude/hooks/commit-gate.py）がこの印を照らし合わせる。
 */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashOf, writeStamp } from './harness-stamp.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const PROJECTS = resolve(ROOT, '..');
const JSV = join(PROJECTS, 'JSVisualizer-multilang');
const PY = join(PROJECTS, 'PyVisualizer');
const JAVA = join(PROJECTS, 'JavaVisualizer');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const ONLY = new Set((arg('--only') ?? 'js,py,java').split(','));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const BASE = arg('--base') ?? git(JSV, 'describe', '--tags', '--abbrev=0', '--match', 'multilang-*', 'HEAD');
const hashAtStart = hashOf('siblings');
console.log(`比べる相手：${BASE}（${git(JSV, 'rev-parse', '--short', BASE)}）。今の作業ツリーの画面のソース：${hashAtStart.slice(0, 12)}`);

// 比べる相手の作業ツリー（node_modules と、git に入っていない JS のエンジンの bundle は、今のものを使う）
const baseDir = mkdtempSync(join(tmpdir(), 'jsv-base-'));
git(JSV, 'worktree', 'add', '--detach', baseDir, BASE);
process.on('exit', () => { try { git(JSV, 'worktree', 'remove', '--force', baseDir); } catch { /* 消えていてもよい */ } });
symlinkSync(join(JSV, 'node_modules'), join(baseDir, 'node_modules'));
copyFileSync(join(JSV, 'web/interpreter.bundle.js'), join(baseDir, 'web/interpreter.bundle.js'));
const esbuild = join(JSV, 'node_modules/.bin/esbuild');
for (const dir of [baseDir, JSV]) {
  execFileSync(esbuild, ['src/app.js', '--bundle', '--format=esm', '--outfile=web/app.bundle.js', '--log-level=warning'], { cwd: dir, stdio: 'inherit' });
}

/** 子のプロセスを動かし、終了コードと出力の最後の行を返す */
function runChild(label, cmd, args, opts) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { ...opts, env: { ...process.env, TAB_WAIT: '600', ...(opts.env ?? {}) } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => {
      const last = out.trim().split('\n').at(-1);
      console.log(`${code === 0 ? '✓' : '✗'} ${label}：${last}`);
      if (code !== 0) console.log(out.split('\n').filter(l => l.startsWith('✗') || /^\s+(前|後|A|B):/.test(l)).slice(0, 20).join('\n'));
      res({ label, code, last });
    });
  });
}

const tmp = mkdtempSync(join(tmpdir(), 'siblings-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
const jobs = [];
if (ONLY.has('js')) {
  const cap = join(PY, 'scripts/capture-js-dom.mjs');
  jobs.push((async () => {
    const [a, b] = await Promise.all([
      runChild('JS 版の記録（変更前）', 'node', [cap, baseDir, join(tmp, 'js-base.json')], { cwd: PY, env: { PORT: '8131' } }),
      runChild('JS 版の記録（変更後）', 'node', [cap, JSV, join(tmp, 'js-new.json')], { cwd: PY, env: { PORT: '8132' } }),
    ]);
    if (a.code || b.code) return { label: 'JS 版', code: 1 };
    return runChild('JS 版の比較', 'node', [cap, '--compare', join(tmp, 'js-base.json'), join(tmp, 'js-new.json')], { cwd: PY });
  })());
}
const site = join(ROOT, 'scripts/lib/site-dom-compare.mjs');
if (ONLY.has('py')) jobs.push(runChild('Python 版', 'node', [site, PY, baseDir, '8142'], { cwd: ROOT }));
if (ONLY.has('java')) jobs.push(runChild('Java 版', 'node', [site, JAVA, baseDir, '8140'], { cwd: ROOT }));
const results = await Promise.all(jobs);

const hashAtEnd = hashOf('siblings');
const ok = results.every(r => r.code === 0);
if (hashAtEnd !== hashAtStart) {
  console.log('✗ 確かめている途中で、画面のソースが変わった（HAR-004）。確かめていないものがあるので、もう一度流す');
  process.exit(1);
}
if (!ok) {
  console.log('✗ 変わった画面がある（意図した変更なら、どの言語の何が変わったかを ADR に書き、比べる相手を新しいタグにして流し直す）');
  process.exit(1);
}
if (ONLY.size === 3) {
  writeStamp('siblings', { base: BASE, results: results.map(r => `${r.label}：${r.last}`) }, hashAtStart);
  console.log('印を書いた（.harness/siblings.json）。画面の作業ブランチにタグを付けられる');
}
