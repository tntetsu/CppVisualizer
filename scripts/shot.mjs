/**
 * shot.mjs — C 版の 1 つの場面のスクリーンショット（docs/harness-plan.md 1-2）
 *
 *   node scripts/shot.mjs <サンプル | ファイル.c | ファイル.cpp> [--human N] [--expr N] [--end] [--human-back N] [--tab memory] [--lang en] [--cpp] [-o 出力.png]
 * C++ 版（web/cpp/）は、.cpp のファイル・samples/cpp のサンプル・--cpp で開く
 *
 * 例：node scripts/shot.mjs 30_pointers_swap --human 6 --tab memory -o /tmp/claude-xxx/swap.png
 *     node scripts/shot.mjs tests/cases/02_pointers.c --end --human-back 1 --tab memory
 * タブの名前：state trace exectrace subst exprtrace colorbox heatmap calltree lifetime controlflow memory objgraph
 * ブラウザのエラーがあれば表示し、終了コード 1。
 */
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openSite } from './lib/c-page.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const TABS = ['state', 'trace', 'exectrace', 'subst', 'exprtrace', 'colorbox', 'heatmap', 'calltree', 'lifetime', 'controlflow', 'memory', 'objgraph'];
const USAGE = '使い方：node scripts/shot.mjs <サンプル | ファイル.c> [--human N] [--expr N] [--end] [--human-back N] [--tab 名前] [--lang ja|en] [-o 出力.png]';

const args = process.argv.slice(2);
const opt = (name, def = null) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const target = args[0];
// 名前・ファイルを確かめてから撮る（--help をサンプルの名前と読んで、既定の出力先に書いていた。HAR-006 のテストが見つけた）
if (!target || target.startsWith('-')) {
  console.error(USAGE);
  process.exit(2);
}
// C++ 版：--cpp か、.cpp のファイル・samples/cpp のサンプル
const cppSite = args.includes('--cpp') || target.endsWith('.cpp') || existsSync(join(ROOT, 'samples/cpp', `${target}.cpp`));
if (!existsSync(target) && !existsSync(join(ROOT, 'samples/c', `${target}.c`)) && !existsSync(join(ROOT, 'samples/cpp', `${target}.cpp`))) {
  console.error(`サンプル・ファイル ${target} がありません（サンプルは samples/c/ の名前から .c を除いたもの）\n${USAGE}`);
  process.exit(2);
}
if (opt('--tab') && !TABS.includes(opt('--tab'))) {
  console.error(`タブ ${opt('--tab')} はありません。タブの名前：${TABS.join(' ')}`);
  process.exit(2);
}
// 出力先を省いたら、一時ディレクトリに書く（リポジトリの直下に置かない。HAR-006）
const out = opt('-o', join(tmpdir(), 'cppv-shot.png'));
const site = await openSite({ port: 8162 });
const page = await site.open({
  ...(existsSync(target) ? { code: readFileSync(target, 'utf8') } : { sample: target }),
  human: Number(opt('--human', 0)), expr: Number(opt('--expr', 0)), end: args.includes('--end'),
  humanBack: Number(opt('--human-back', 0)), tab: opt('--tab'), lang: opt('--lang'), site: cppSite ? 'cpp' : 'c',
});
await page.screenshot({ path: out });
const step = await page.locator('#step-counter').textContent().catch(() => '');
console.log(`${out}（ステップ ${step?.trim()}）`);
if (page.errors.length) console.log(`ブラウザのエラー：\n  ${page.errors.join('\n  ')}`);
await site.close();
process.exit(page.errors.length ? 1 : 0);
