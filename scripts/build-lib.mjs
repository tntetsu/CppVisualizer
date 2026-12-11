/**
 * build-lib.mjs — インタープリター単体の配布物（c-interpreter・cpp-interpreter）を作る（ADR-028）
 *
 *   node scripts/build-lib.mjs                 # dist/ に c-interpreter.js・cpp-interpreter.js と 2 つの CLI（今のソース。確認用）
 *   node scripts/build-lib.mjs --out <dir>     # 出力先を変える
 *   node scripts/build-lib.mjs --release       # 版の付いた名前（c-interpreter-0.1.0.js など）で dist/ に作る。Release に付けるもの
 *
 * - ライブラリ：src/lib/c-interpreter.js・cpp-interpreter.js を、共通コア（js-interpreter/core）と @lezer/cpp を中に含めた
 *   1 つの ES モジュールにする（言語ごとに 1 つ。中身は同じエンジン。ADR-028 決定 1）。ブラウザでも Node でも動く（DOM を使わない）
 * - CLI：scripts/run.mjs を、ライブラリを中に含めた 1 ファイルにする（Node 用）。言語は CLI の名前で決まる（__CLI_LANGUAGE__）
 * - 先頭に、中に含めたパッケージのライセンスの表示を付ける（esbuild の metafile から集める）
 * - BUILD に、版・共通コアのタグ（ci.yml の INTERP_CORE_REF）とコミット・CppVisualizer のコミットを埋める（language は入口が足す）
 *
 * --release は、次がそろわなければ止まる（PyVisualizer の library-plan.md 7 節）：作業ツリーにコミットしていない変更がない、
 * 共通コアの作業ツリーが CI のタグと同じ（src・package.json）、その版のタグがまだない、docs/library.md の変更の記録にその版がある
 */
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { VERSION } from '../src/lib/version.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const git = (args, cwd = ROOT) => {
  try { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
};

/** CI が使う共通コアのタグ（ci.yml） */
export function coreTag() {
  return readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8').match(/INTERP_CORE_REF:\s*(\S+)/)?.[1] ?? null;
}

/** 言語（C・C++）。配布物はこの 2 つ */
export const LANGUAGES = ['c', 'cpp'];

/** 配布物の名前（言語ごと） */
export function libNames(language, version = null) {
  const v = version ? `-${version}` : '';
  return { lib: `${language}-interpreter${v}.js`, cli: `${language}-interpreter-cli${v}.mjs` };
}

/** Release のタグ（C と C++ で 1 つ。ADR-028 決定 1） */
export const releaseTag = (version) => `cpp-interpreter-v${version}`;

/** 作ったときの情報（BUILD） */
function buildInfo() {
  const coreDir = realpathSync(join(ROOT, 'node_modules/js-interpreter'));
  const dirty = git(['status', '--porcelain']);
  return {
    version: VERSION,
    core: coreTag(),
    coreCommit: git(['rev-parse', 'HEAD'], coreDir),
    commit: git(['rev-parse', 'HEAD']) + (dirty ? '-dirty' : ''),
    source: false,
  };
}

/** 中に含めたパッケージ（metafile の入力のファイルから、package.json のあるディレクトリをたどる） */
function bundledPackages(metafile) {
  const roots = new Map();
  for (const input of Object.keys(metafile.inputs)) {
    let dir = dirname(resolve(ROOT, input));
    while (dir !== dirname(dir) && !existsSync(join(dir, 'package.json'))) dir = dirname(dir);
    if (dir === ROOT || roots.has(dir)) continue;
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const licFile = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map(f => join(dir, f)).find(existsSync);
    const lic = licFile ? readFileSync(licFile, 'utf8') : '';
    roots.set(dir, {
      name: pkg.name,
      license: pkg.license ?? lic.split('\n')[0].replace(/ License$/i, '').trim(),
      copyright: lic.split('\n').find(l => /copyright/i.test(l))?.trim() ?? '',
    });
  }
  return [...roots.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function banner(packages, language) {
  const own = readFileSync(join(ROOT, 'LICENSE'), 'utf8').split('\n').find(l => /copyright/i.test(l)).trim();
  return [
    '/*!',
    ` * ${language}-interpreter ${VERSION} — a ${language === 'c' ? 'C' : 'C++'} interpreter that records every evaluation step (CppVisualizer)`,
    ' * https://github.com/tntetsu/CppVisualizer  docs/library.md',
    ` * MIT License. ${own}`,
    ' * The trace format may change in 0.x versions.',
    ' * Includes:',
    ...packages.map(p => ` *   ${p.name} (${p.license}) ${p.copyright}`),
    ' */',
  ].join('\n');
}

/**
 * 配布物を作る（C と C++ の両方）
 * @param {{outDir?: string, version?: string|null}} [opts] version を渡すと、名前に版を付ける
 * @returns {Promise<{files: {language: string, lib: string, cli: string}[], build: object, packages: object[]}>} 作ったファイルの絶対パス
 */
export async function buildLib({ outDir = join(ROOT, 'dist'), version = null } = {}) {
  mkdirSync(outDir, { recursive: true });
  const build = buildInfo();
  const files = [];
  let packages = [];
  for (const language of LANGUAGES) {
    const names = libNames(language, version);
    const entry = join(ROOT, `src/lib/${language}-interpreter.js`);
    const common = {
      bundle: true,
      format: 'esm',
      define: { __CPP_INTERPRETER_BUILD__: JSON.stringify(build), __CLI_LANGUAGE__: JSON.stringify(language) },
      logLevel: 'warning',
      metafile: true,
    };
    // まず中に含めるパッケージを調べ（書き出さない）、ライセンスの表示を作ってから書き出す
    const probe = await esbuild.build({ ...common, entryPoints: [entry], platform: 'neutral', write: false, outfile: 'probe.js' });
    packages = bundledPackages(probe.metafile);
    const text = banner(packages, language);
    const lib = join(outDir, names.lib);
    const cli = join(outDir, names.cli);
    await esbuild.build({ ...common, entryPoints: [entry], platform: 'neutral', outfile: lib, banner: { js: text } });
    await esbuild.build({ ...common, entryPoints: [join(ROOT, 'scripts/run.mjs')], platform: 'node', outfile: cli, banner: { js: `#!/usr/bin/env node\n${text}` } });
    files.push({ language, lib, cli });
  }
  return { files, build, packages };
}

/**
 * 説明（docs/library.md）の「変更の記録」の見出し（どの深さでもよい）の下の表に、その版の行があるか
 * @param {string} text
 * @param {string} version
 */
export function changelogHas(text, version) {
  const m = text.match(/^(#+) 変更の記録\n([\s\S]*?)(?=^#{1,6} |(?![\s\S]))/m);
  return !!m && m[2].split('\n').some(l => l.startsWith(`| ${version} |`));
}

/** --release の前に確かめること。問題の一覧を返す（空ならそろっている） */
export function releaseProblems() {
  const problems = [];
  if (git(['status', '--porcelain'])) problems.push('作業ツリーにコミットしていない変更がある（Release はコミットしたものから作る）');
  const coreDir = realpathSync(join(ROOT, 'node_modules/js-interpreter'));
  const tag = coreTag();
  if (git(['diff', '--quiet', tag, 'HEAD', '--', 'src', 'package.json'], coreDir) === null) problems.push(`共通コアの作業ツリー（${coreDir}）の src・package.json が CI のタグ ${tag} と違う`);
  if (git(['status', '--porcelain', '--', 'src', 'package.json'], coreDir)) problems.push(`共通コアの作業ツリー（${coreDir}）にコミットしていない変更がある`);
  if (git(['tag', '-l', releaseTag(VERSION)])) problems.push(`タグ ${releaseTag(VERSION)} がもうある（src/lib/version.js の版を上げる）`);
  if (!changelogHas(readFileSync(join(ROOT, 'docs/library.md'), 'utf8'), VERSION)) problems.push(`docs/library.md の「変更の記録」に ${VERSION} の行がない`);
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? resolve(args[outIdx + 1]) : join(ROOT, 'dist');
  const release = args.includes('--release');
  if (release) {
    const problems = releaseProblems();
    if (problems.length) {
      console.error(`Release の配布物を作れない：\n${problems.map(p => `  - ${p}`).join('\n')}`);
      process.exit(1);
    }
  }
  const r = await buildLib({ outDir, version: release ? VERSION : null });
  console.log(`${r.files.flatMap(f => [f.lib, f.cli]).join('\n')}\n${JSON.stringify(r.build)}`);
}
