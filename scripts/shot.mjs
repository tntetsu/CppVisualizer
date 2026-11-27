/**
 * shot.mjs — C 版の 1 つの場面のスクリーンショット（docs/harness-plan.md 1-2）
 *
 *   node scripts/shot.mjs <サンプル | ファイル.c> [--human N] [--expr N] [--end] [--human-back N] [--tab memory] [-o 出力.png]
 *
 * 例：node scripts/shot.mjs 30_pointers_swap --human 6 --tab memory -o /tmp/claude-xxx/swap.png
 *     node scripts/shot.mjs tests/cases/02_pointers.c --end --human-back 1 --tab memory
 * タブの名前：state trace exectrace subst exprtrace colorbox heatmap calltree lifetime controlflow memory objgraph
 * ブラウザのエラーがあれば表示し、終了コード 1。
 */
import { existsSync, readFileSync } from 'node:fs';
import { openSite } from './lib/c-page.mjs';

const args = process.argv.slice(2);
const opt = (name, def = null) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const target = args[0];
if (!target) {
  console.error('使い方：node scripts/shot.mjs <サンプル | ファイル.c> [--human N] [--expr N] [--end] [--human-back N] [--tab 名前] [-o 出力.png]');
  process.exit(2);
}
const out = opt('-o', 'shot.png');
const site = await openSite({ port: 8162 });
const page = await site.open({
  ...(existsSync(target) ? { code: readFileSync(target, 'utf8') } : { sample: target }),
  human: Number(opt('--human', 0)), expr: Number(opt('--expr', 0)), end: args.includes('--end'),
  humanBack: Number(opt('--human-back', 0)), tab: opt('--tab'),
});
await page.screenshot({ path: out });
const step = await page.locator('#step-counter').textContent().catch(() => '');
console.log(`${out}（ステップ ${step?.trim()}）`);
if (page.errors.length) console.log(`ブラウザのエラー：\n  ${page.errors.join('\n  ')}`);
await site.close();
process.exit(page.errors.length ? 1 : 0);
