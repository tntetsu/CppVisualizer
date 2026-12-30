/**
 * build.mjs — CppVisualizer のビルド
 *
 * JSVisualizer のフロントエンド（js-visualizer、作業ブランチ feature/multilang）を、C・C++ の言語プロファイルで
 * 起動する入口をバンドルし、サイトごとに出力する。サイトは 2 つ（C 版 web/c/ と C++ 版 web/）。
 * Phase 0 では C 版だけ（C++ 版は Phase 5）。
 *
 * - virtual:c-samples … samples/c/*.c と samples/c/samples.json を組み込みサンプルにする
 * - JSVisualizer の JS プロファイルが import する JS のエンジン（web/interpreter.bundle.js）は空の代わりに差し替える
 * - codemirror・@codemirror/*・@lezer/{common,highlight,lr} は JSVisualizer 側の 1 か所から解決する
 *   （CodeMirror は同じパッケージが 2 つ読み込まれると動かない）
 * - index.html・style.css は JSVisualizer からコピーし、画面の名前をサイトの名前にする
 * - マニュアル（manual/<サイト>/manual.html・manual.en.html と ja・en のスクリーンショット）をサイトにコピーする
 *   （画面の「?」が manual.html・manual.en.html を開く）
 * - サイトの直下（web/）は C++ 版、web/c/ は C 版
 * - インタープリター単体（ADR-028）：web/lib/ に利用例（lib/example.html）と、今のソースから作った c-interpreter.js・
 *   cpp-interpreter.js を置く（手元の確認用）。公開のときは、ワークフローが web/lib/ の配布物を Release に出した版に置き換える
 *   （scripts/lib-releases.mjs）
 *
 *   node scripts/build.mjs          # web/（C++ 版）と web/c/（C 版）にビルド
 *   node scripts/build.mjs --serve  # ビルドして http://127.0.0.1:8125/（C++ 版）・/c/（C 版）で配信
 */
import * as esbuild from 'esbuild';
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const JSV = realpathSync(join(ROOT, 'node_modules/js-visualizer'));
const WEB = join(ROOT, 'web');

/** サイト：入口・サンプルのディレクトリ・出力先・画面の名前 */
/**
 * JS のエンジン（web/interpreter.bundle.js）の代わりに入れるもの（HAR-038）。画面のソース（dir の下の .js）が
 * エンジンから import する名前を集め、すべて何もしない形で出す。名前を手で書いていたときは、JS の言語プロファイルが
 * 新しい名前（describeValue・flowOf）を読むようになるたびに、ビルドが落ちた（JSVisualizer の a88ca48）。
 * 大文字で始まる名前はクラス（ExecutionError は instanceof で使うので Error を継ぐ）、ほかは undefined を返す関数
 */
export function engineStub(dir) {
  const names = new Set();
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name.endsWith('.js')) {
        const text = readFileSync(join(d, e.name), 'utf8');
        for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*interpreter\.bundle\.js['"]/g)) {
          for (const part of m[1].split(',')) {
            const name = part.trim().split(/\s+as\s+/)[0];
            if (name) names.add(name);
          }
        }
      }
    }
  };
  walk(dir);
  return [...names].sort().map(n => /^[A-Z]/.test(n)
    ? `export class ${n}${/Error$/.test(n) ? ' extends Error' : ''} {}\n`
    : `export const ${n} = () => undefined;\n`).join('');
}

export const SITES = [
  { id: 'c', title: 'CVisualizer', entry: 'src/app-c.js', samples: 'samples/c', ext: '.c', manual: 'manual/c', out: join(WEB, 'c') },
  // C++ 版（Phase 5d から）：サイトの直下（…/CppVisualizer/）
  { id: 'cpp', title: 'CppVisualizer', entry: 'src/app-cpp.js', samples: 'samples/cpp', ext: '.cpp', manual: 'manual/cpp', out: WEB },
];

/**
 * サンプル（.c）と samples.json（表示名・分類・既定のサンプル）を読む。食い違いがあればエラーにする。
 * @returns {{ samples: {id, label, code}[], groups: {label, keys}[], defaultSample: string }}
 */
export function readSamples(site = SITES[0]) {
  const dir = join(ROOT, site.samples);
  const manifest = JSON.parse(readFileSync(join(dir, 'samples.json'), 'utf8'));
  const files = readdirSync(dir).filter(f => f.endsWith(site.ext)).map(f => f.slice(0, -site.ext.length)).sort();
  const labels = new Map(manifest.groups.flatMap(g => g.items));
  const missing = files.filter(id => !labels.has(id));
  const orphan = [...labels.keys()].filter(id => !files.includes(id));
  if (missing.length || orphan.length) {
    throw new Error(`${site.samples}/samples.json と ${site.samples}/*${site.ext} が食い違っています（未登録: ${missing.join(', ') || 'なし'}、ファイルなし: ${orphan.join(', ') || 'なし'}）`);
  }
  return {
    samples: files.map(id => ({ id, label: labels.get(id), code: readFileSync(join(dir, `${id}${site.ext}`), 'utf8') })),
    groups: manifest.groups.map(g => ({ label: g.label, keys: g.items.map(([id]) => id) })),
    defaultSample: manifest.default,
  };
}

const plugin = (site) => ({
  name: 'cpp-visualizer',
  setup(build) {
    build.onResolve({ filter: /^virtual:c-samples$/ }, () => ({ path: `${site.id}-samples`, namespace: 'virtual' }));
    build.onLoad({ filter: /.*/, namespace: 'virtual' }, () => {
      const { samples, groups, defaultSample } = readSamples(site);
      const map = Object.fromEntries(samples.map(s => [s.id, { label: s.label, code: s.code }]));
      return {
        contents: `export const SAMPLES = ${JSON.stringify(map)};\n`
          + `export const SAMPLE_GROUPS = ${JSON.stringify(groups)};\n`
          + `export const DEFAULT_SAMPLE = ${JSON.stringify(defaultSample)};\n`,
        loader: 'js',
      };
    });
    // JS のエンジンは含めない。画面が JS のエンジンから読み込む名前を集めて、すべて何もしない形で出す（HAR-038）
    build.onResolve({ filter: /interpreter\.bundle\.js$/ }, () => ({ path: 'js-engine-stub', namespace: 'stub' }));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: engineStub(join(JSV, 'src')), loader: 'js' }));
    // CodeMirror と Lezer の共有パッケージは JSVisualizer 側から解決する
    build.onResolve({ filter: /^(codemirror|@codemirror\/(state|view|language|autocomplete|commands|lint|search)|@lezer\/(common|highlight|lr))$/ }, async (args) => {
      if (args.pluginData?.dedupe) return undefined;
      const r = await build.resolve(args.path, { kind: args.kind, resolveDir: JSV, pluginData: { dedupe: true } });
      return r.errors.length ? undefined : { path: r.path };
    });
  },
});

/**
 * 画面のテスト・撮影（scripts/lib/c-page.mjs）が置いた一時的な JSON（samples/_ui-<pid>-<n>.json）のうち、置いたプロセスがもう
 * 動いていないものを消す（強制終了で残った分。台帳 XR-077）。動いているプロセスのものは、並んで流れているテストのものなので残す
 */
function removeStaleTemps(dir) {
  for (const f of readdirSync(dir)) {
    const pid = Number(f.match(/^_ui-(\d+)-\d+\.json$/)?.[1]);
    if (!pid) continue;
    try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') rmSync(join(dir, f), { force: true }); }
  }
}

export async function build() {
  const all = {};
  for (const site of SITES) {
    mkdirSync(join(site.out, 'samples'), { recursive: true });
    removeStaleTemps(join(site.out, 'samples'));
    const html = readFileSync(join(JSV, 'web/index.html'), 'utf8')
      .replace('<title>JSVisualizer</title>', `<title>${site.title}</title>`)
      .replace('<h1 class="app-title">JSVisualizer</h1>', `<h1 class="app-title">${site.title}</h1>`);
    writeFileSync(join(site.out, 'index.html'), html);
    copyFileSync(join(JSV, 'web/style.css'), join(site.out, 'style.css'));
    if (site.manual) {
      const manual = join(ROOT, site.manual);
      for (const f of ['manual.html', 'manual.en.html']) copyFileSync(join(manual, f), join(site.out, f));
      for (const lang of ['ja', 'en']) cpSync(join(manual, lang), join(site.out, 'manual', lang), { recursive: true });
    }
    // ?code= で読める形でもサンプルを書き出す（確認用）
    const { samples } = readSamples(site);
    for (const s of samples) writeFileSync(join(site.out, `samples/${s.id}.json`), JSON.stringify({ title: s.id, code: s.code }));
    await esbuild.build({
      entryPoints: [join(ROOT, site.entry)],
      bundle: true,
      format: 'esm',
      outfile: join(site.out, 'app.bundle.js'),
      plugins: [plugin(site)],
      logLevel: 'warning',
    });
    all[site.id] = samples;
  }
  // インタープリター単体（ADR-028）：C 版・C++ 版で 1 か所（web/lib/）
  const libDir = join(ROOT, 'web/lib');
  mkdirSync(libDir, { recursive: true });
  copyFileSync(join(ROOT, 'lib/example.html'), join(libDir, 'example.html'));
  const { buildLib } = await import('./build-lib.mjs');
  const { files } = await buildLib({ outDir: libDir });
  for (const f of files) rmSync(f.cli, { force: true });   // CLI は Pages に置かない（Release に付ける）。force：テストの中でビルドが並んで走り、ほかのビルドが先に消すことがある
  return all;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await build();
  console.log('built web/');
  if (process.argv.includes('--serve')) {
    const { serveFree } = await import('./lib/serve-free.mjs');
    const { port } = await serveFree({ servedir: WEB, host: '127.0.0.1', port: 8125 });   // ふさがっていたら次のポート（XR-010）
    console.log(`http://127.0.0.1:${port}/（C++ 版）  http://127.0.0.1:${port}/c/（C 版）`);
  }
}
