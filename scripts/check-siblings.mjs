/**
 * check-siblings.mjs — 画面（JSVisualizer の作業ブランチ）を変えたとき、JS 版・Python 版・Java 版の画面が変わらないことを確かめる
 * （docs/harness-plan.md 1-3・3-5、HAR-004）
 *
 *   node scripts/check-siblings.mjs [--base <タグ・コミット>] [--all | --only js,py,java]
 *
 * 比べる相手（既定は、作業ブランチの最新の multilang-* のタグ）を一時的な作業ツリーにビルドし、今の作業ツリーと比べる：
 * - JS 版：組み込みサンプル・記事の題材の全部 × 5 時点 × 全タブ（scripts/lib/js-dom-compare.mjs）
 * - Python 版・Java 版：各サイトを、変更前と変更後の画面でビルドし、全サンプル × 5 時点 × 全タブ（scripts/lib/site-dom-compare.mjs）
 * どの言語と比べるか（HAR-015）：既定は、JS 版と、変更したファイルがその言語だけの機能を使う言語（scripts/lib/sibling-select.mjs）。
 * --all ですべて。**印はすべてを比べたときだけ書く**（タグを付ける前は --all で流す）。
 * タブを切り替えたら、表示が落ち着くまで待って記録する（scripts/lib/dom-capture.mjs。以前は 600 ms 待ち、1 時間ほどかかった）。
 *
 * **始まりと終わりで、画面のソースの中身のハッシュを比べる**。途中でソースが変わったら、確かめていないものを
 * 確かめたことにしないよう失敗にする（HAR-004）。すべて同じなら、印（.harness/siblings.json）を書く。
 * 画面の作業ブランチにタグを付ける前に、hook（.claude/hooks/commit-gate.py）がこの印を照らし合わせる。
 */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashOf, writeStamp } from './harness-stamp.mjs';
import { distinctiveFeatures, selectSiblings } from './lib/sibling-select.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const PROJECTS = resolve(ROOT, '..');
const JSV = join(PROJECTS, 'JSVisualizer-multilang');
const PY = join(PROJECTS, 'PyVisualizer');
const JAVA = join(PROJECTS, 'JavaVisualizer');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const BASE = arg('--base') ?? git(JSV, 'describe', '--tags', '--abbrev=0', '--match', 'multilang-*', 'HEAD');
const hashAtStart = hashOf('siblings');
console.log(`比べる相手：${BASE}（${git(JSV, 'rev-parse', '--short', BASE)}）。今の作業ツリーの画面のソース：${hashAtStart.slice(0, 12)}`);

// どの言語と比べるか（HAR-015）
const ONLY = (() => {
  if (arg('--only')) return new Set(arg('--only').split(','));
  if (process.argv.includes('--all')) return new Set(['js', 'py', 'java']);
  const changedPaths = [
    ...git(JSV, 'diff', '--name-only', BASE, '--', 'src', 'web/index.html').split('\n'),
    ...git(JSV, 'ls-files', '-o', '--exclude-standard', '--', 'src').split('\n'),
  ].filter(Boolean);
  const changed = changedPaths.filter(p => existsSync(join(JSV, p))).map(p => ({ path: p, text: readFileSync(join(JSV, p), 'utf8') }));
  const idx = readFileSync(join(JSV, 'src/lang/index.js'), 'utf8');
  const js = readFileSync(join(JSV, 'src/lang/javascript.js'), 'utf8');
  const features = {
    py: distinctiveFeatures(idx, readFileSync(join(PY, 'src/lang/python.js'), 'utf8'), js),
    java: distinctiveFeatures(idx, readFileSync(join(JAVA, 'src/lang/java.js'), 'utf8'), js),
  };
  const { langs, reasons } = selectSiblings(changed, features);
  console.log(`比べる言語：${[...langs].join('・')}（${reasons.join('、')}）。すべてと比べるなら --all`);
  return langs;
})();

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
    const p = spawn(cmd, args, { ...opts, env: { ...process.env, ...(opts.env ?? {}) } });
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

const jobs = [];
if (ONLY.has('js')) jobs.push(runChild('JS 版', 'node', [join(ROOT, 'scripts/lib/js-dom-compare.mjs'), JSV, baseDir, '8131'], { cwd: ROOT }));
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
if (ONLY.size !== 3) console.log('（選んだ言語だけを比べたので、印は書かない。タグを付ける前は --all で流す）');
if (ONLY.size === 3) {
  writeStamp('siblings', { base: BASE, results: results.map(r => `${r.label}：${r.last}`) }, hashAtStart);
  console.log('印を書いた（.harness/siblings.json）。画面の作業ブランチにタグを付けられる');
}
