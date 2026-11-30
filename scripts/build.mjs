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
 * - web/index.html は、C++ 版ができるまで C 版（c/）へ案内するページ
 *
 *   node scripts/build.mjs          # web/c/ にビルド
 *   node scripts/build.mjs --serve  # ビルドして http://127.0.0.1:8125/c/ で配信
 */
import * as esbuild from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const JSV = realpathSync(join(ROOT, 'node_modules/js-visualizer'));
const WEB = join(ROOT, 'web');

/** サイト：入口・サンプルのディレクトリ・出力先・画面の名前 */
export const SITES = [
  { id: 'c', title: 'CVisualizer', entry: 'src/app-c.js', samples: 'samples/c', ext: '.c', manual: 'manual/c', out: join(WEB, 'c') },
  // C++ 版（Phase 5）：作っている間は web/cpp/（公開するサイトの直下には 5d で移す。直下は C 版への案内のまま）
  { id: 'cpp', title: 'CppVisualizer', entry: 'src/app-cpp.js', samples: 'samples/cpp', ext: '.cpp', manual: null, out: join(WEB, 'cpp') },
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
    // JS のエンジンは含めない
    build.onResolve({ filter: /interpreter\.bundle\.js$/ }, () => ({ path: 'js-engine-stub', namespace: 'stub' }));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export class JSDebugger {}\nexport class ExecutionError extends Error {}\n', loader: 'js',
    }));
    // CodeMirror と Lezer の共有パッケージは JSVisualizer 側から解決する
    build.onResolve({ filter: /^(codemirror|@codemirror\/(state|view|language|autocomplete|commands|lint|search)|@lezer\/(common|highlight|lr))$/ }, async (args) => {
      if (args.pluginData?.dedupe) return undefined;
      const r = await build.resolve(args.path, { kind: args.kind, resolveDir: JSV, pluginData: { dedupe: true } });
      return r.errors.length ? undefined : { path: r.path };
    });
  },
});

/** C++ 版ができるまでの、サイトの直下のページ（C 版へ移る） */
const ROOT_PAGE = `<!doctype html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CppVisualizer</title>
  <meta http-equiv="refresh" content="0; url=c/" />
</head>
<body>
  <p>C 版（CVisualizer）は <a href="c/">c/</a> です。C++ 版は準備中です。</p>
  <p lang="en">The C version (CVisualizer) is at <a href="c/">c/</a>. The C++ version is in preparation.</p>
</body>
</html>
`;

export async function build() {
  const all = {};
  for (const site of SITES) {
    mkdirSync(join(site.out, 'samples'), { recursive: true });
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
  // サイトの直下（…/CppVisualizer/）は C++ 版の場所。C++ 版（Phase 5）ができるまでは、C 版へ案内する
  if (!existsSync(join(WEB, 'app.bundle.js'))) writeFileSync(join(WEB, 'index.html'), ROOT_PAGE);
  return all;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await build();
  console.log('built web/');
  if (process.argv.includes('--serve')) {
    const ctx = await esbuild.context({});
    const { port } = await ctx.serve({ servedir: WEB, host: '127.0.0.1', port: 8125 });
    console.log(`http://127.0.0.1:${port}/c/`);
  }
}
