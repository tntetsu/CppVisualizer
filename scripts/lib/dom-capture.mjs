/**
 * dom-capture.mjs — 画面の回帰テストの共通部品：1 本のサンプルの全場面（5 つの時点 × 全タブ）を取り込み、比べる（HAR-015）
 *
 * capture-dom.mjs（C 版）・site-dom-compare.mjs（Python 版・Java 版）・js-dom-compare.mjs（JS 版）が使う。
 * 以前は 3 つの道具に同じ処理が写してあり、タブを切り替えてから決まった時間（600 ms）待っていた。
 * いまは、描画のフレームを進めながら、表示が 2 フレーム続けて変わらなくなったら取り込む（settledSnapshot）。
 * 画面のビューが描画を遅らせるのは requestAnimationFrame（2 段まで）と、実行トレースの図の IntersectionObserver
 * （取り込みで中身を空にする。HAR-013）だけで、setTimeout で描くビューはない。
 */
import { pageSnapshot } from './page-snapshot.mjs';
import { waitForCode } from './page-ready.mjs';

/** 表示が落ち着くまで待つ上限（ms）。超えたら、そのときの表示を取り込み、落ち着かなかったことを数える */
export const SETTLE_MAX_MS = Number(process.env.SETTLE_MAX_MS ?? 3000);

/**
 * ページの中で動かす式：フレームを進めながら、表示（pageSnapshot）が 2 フレーム続けて同じになったら返す
 * @returns {string} page.evaluate に渡す式
 */
export function settledSnapshotScript(maxMs = SETTLE_MAX_MS) {
  return `(async () => {
    const take = ${pageSnapshot.toString()};
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const t0 = performance.now();
    let prev = null, same = 0, s;
    for (;;) {
      await frame();
      s = take();
      const key = [s.view, s.console, s.counter, s.error, s.code].join('\\u0000');
      if (key === prev) { if (++same >= 2) return s; } else { same = 0; prev = key; }
      if (performance.now() - t0 > ${maxMs}) return { ...s, unsettled: true };
    }
  })()`;
}

/**
 * 表示の HTML から、レイアウトで決まる数（座標・幅・高さ）を取り除く。
 * SVG の座標の属性・style の位置と大きさ・px の値を消し、ほかの属性と文字はそのまま残す
 */
export function normalize(html) {
  return html
    .replace(/\s(d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|viewBox|points|transform|stroke-dasharray)="[^"]*"/g, '')
    .replace(/(left|top|right|bottom|width|height|min-width|max-width|min-height|max-height|flex-basis|transform)\s*:\s*[^;"]*;?/g, '')
    .replace(/(-?\d+(\.\d+)?)px/g, 'Npx')
    .replace(/\sstyle="\s*"/g, '');
}

/** ステップの時点：最初・「人」で 5 回・式で 3 回・「人」でさらに 15 回・最後 */
const POSITIONS = [['start', []], ['human5', [['#btn-human-forward', 5]]], ['expr3', [['#btn-expr-forward', 3]]],
  ['human20', [['#btn-human-forward', 15]]], ['end', [['#btn-end', 1]]]];

/**
 * 1 本のサンプルを開いて実行し、全場面の表示を取り込む。
 * @param {import('playwright').Browser} browser
 * @param {string} url  ページの URL（?code=… でサンプルを指定する）
 * @param {{ select?: string, perturb?: boolean }} [opts]  select：サンプルの選択欄の値（JS 版の組み込みサンプル）。
 *   perturb：文字の幅をわざと変える（正規化がレイアウトの違いを吸収できるかの確認用）
 * @returns {Promise<{ record: Object<string, string>, unsettled: number }>}
 */
export async function captureScenes(browser, url, { select = null, perturb = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, locale: 'ja-JP' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url, { waitUntil: 'networkidle' });
  await waitForCode(page, url);   // ?code= のサンプルを読み終えてから実行する（XR-011。HAR-025）
  if (select) await page.selectOption('#sample-select', select);
  if (perturb) await page.addStyleTag({ content: '* { letter-spacing: 0.7px !important; }' });
  // クリックは DOM の click() で行う（ツールチップなどが重なっても止まらないように）
  const domClick = (sel) => page.evaluate((q) => document.querySelector(q)?.click(), sel);
  const settled = settledSnapshotScript();
  await domClick('#btn-run');
  await page.evaluate(settled);
  const tabs = await page.locator('#view-tabs [data-view]').evaluateAll(els => els.map(e => e.dataset.view));
  const record = {};
  let unsettled = 0;
  for (const [pos, clicks] of POSITIONS) {
    for (const [sel, n] of clicks) {
      for (let i = 0; i < n; i++) {
        if (!(await page.locator(sel).isEnabled())) break;
        await domClick(sel);
      }
    }
    for (const t of tabs) {
      await domClick(`#view-tabs [data-view="${t}"]`);
      const s = await page.evaluate(settled);
      if (s.unsettled) unsettled++;
      record[`${pos}|${t}`] = normalize(s.view);
      record[`${pos}|code`] = normalize(s.code);   // コード表示はタブで変わらないので、位置ごとに 1 つ
      record[`${pos}|status`] = `ステップ ${s.counter} / エラー ${s.error} / コンソール ${s.console}`;
    }
  }
  record.pageerrors = errors.join('\n');
  await context.close();
  return { record, unsettled };
}

/** 違う所を表示する（最初の 3 件）。違いの数を返す */
export function compareRecords(a, b, log = console.log) {
  let diff = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] === b[k]) continue;
    diff++;
    if (diff <= 3) {
      const x = a[k] ?? '（なし）', y = b[k] ?? '（なし）';
      let i = 0; while (i < x.length && x[i] === y[i]) i++;
      log(`    ${k}\n      前: …${x.slice(Math.max(0, i - 80), i + 120)}\n      後: …${y.slice(Math.max(0, i - 80), i + 120)}`);
    }
  }
  return diff;
}
