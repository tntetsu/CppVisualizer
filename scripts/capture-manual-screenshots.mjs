/**
 * capture-manual-screenshots.mjs — マニュアル（manual/c/・manual/cpp/ の manual.html・manual.en.html）のスクリーンショットを撮り直す
 *
 * JavaVisualizer の同名のスクリプトをもとに、C・C++ のサンプルで撮るようにしたもの。
 * ビルド（scripts/build.mjs）してから web/ をその場でローカル配信し、日本語表示・英語表示それぞれの画面を撮影して
 * manual/<サイト>/ja・manual/<サイト>/en に保存する（画面を変更したら実行し、画像をコミットする）。ポートは 8163。
 *
 * 実行: node scripts/capture-manual-screenshots.mjs [c|cpp]   （省略すると両方）
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from './build.mjs';
import { serveFree } from './lib/serve-free.mjs';
import { waitForCode } from './lib/page-ready.mjs';

const ROOT    = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WEB_DIR = path.join(ROOT, 'web');
let PORT      = 8163;   // ふさがっていたら次のポート（serveFree が決める。XR-010）

/** 撮影に使う、サンプルにないプログラム（web/c/samples/ に JSON として置き、?code= で開く） */
const EXTRA_C = {
  // 実行時エラー：配列の範囲の外（未定義動作を見つけて止まる）
  'manual-error': '#include <stdio.h>\n\nint main(void) {\n    int a[3] = {10, 20, 30};\n    int sum = 0;\n    for (int i = 0; i <= 3; i++) {\n        sum += a[i];\n    }\n    printf("%d\\n", sum);\n    return 0;\n}\n',
  // 注意（ADR-007）と解放し忘れ（ADR-006）：コンソールの最初と最後の行
  'manual-notice': '#include <stdio.h>\n#include <stdlib.h>\n\nint main(void) {\n    int *a = malloc(sizeof(int) * 3);\n    int n = 0;\n    if (n = 3) {\n        printf("n = %d\\n", n);\n    }\n    for (int i = 0; i < n; i++) {\n        a[i] = i * 10;\n    }\n    printf("%d\\n", a[2]);\n    return 0;\n}\n',
};

/** C++ 版の撮影に使う、サンプルにないプログラム（web/samples/ に置く） */
const EXTRA_CPP = {
  'manual-error': '#include <iostream>\nusing namespace std;\n\nint main() {\n    int a[3] = {10, 20, 30};\n    int sum = 0;\n    for (int i = 0; i <= 3; i++) {\n        sum += a[i];\n    }\n    cout << sum << endl;\n    return 0;\n}\n',
  'manual-notice': '#include <iostream>\nusing namespace std;\n\nint main() {\n    int *a = new int[3];\n    int n = 0;\n    if (n = 3) {\n        cout << "n = " << n << endl;\n    }\n    for (int i = 0; i < n; i++) {\n        a[i] = i * 10;\n    }\n    cout << a[2] << endl;\n    return 0;\n}\n',
};

/**
 * サイトごとの撮影の設定。scenes の人のステップの数は、画面を見て決めたもの（サンプルを変えたら撮った画像を見直す）
 * - pointers：メモリのビュー（関数の引数から呼び出し元の変数への矢印）
 * - list：HEAP の箱を next でつないだところ（解放する前）
 * - cls：C++ だけ。クラスのオブジェクトとメンバ関数（this）
 */
const SITES = {
  c:   { dir: 'manual/c',   home: '/c/', web: 'c', extra: EXTRA_C,
         scenes: { pointers: ['30_pointers_swap', 6], list: ['19_linked_list', 40] } },
  cpp: { dir: 'manual/cpp', home: '/',   web: '',  extra: EXTRA_CPP,
         scenes: { pointers: ['30_references', 6], list: ['19_linked_list', 30], cls: ['33_class', 9] } },
};

/**
 * @param {import('playwright').Browser} browser
 * @param {keyof SITES} siteId
 * @param {'ja'|'en'} lang
 */
async function captureLang(browser, siteId, lang) {
  const site = SITES[siteId];
  const out = path.join(ROOT, site.dir, lang);
  fs.mkdirSync(out, { recursive: true });

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // 表示言語を固定する（新しい context なので、前回のタブ・幅などは残っていない）
  await context.addInitScript((l) => localStorage.setItem('jsv-lang', l), lang);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const home = `http://127.0.0.1:${PORT}${site.home}`;
  await page.goto(home, { waitUntil: 'networkidle' });

  const shot = (file) => page.screenshot({ path: path.join(out, file) });
  // コード表示エリアはペインの高さいっぱいで下が空白になるため、コードのある範囲だけに切り詰める
  const shotCode = async (file) => {
    const display = page.locator('#code-display');
    const box = await display.boundingBox();
    const codeHeight = await display.evaluate((el) => {
      const last = el.querySelector(':scope > *:last-child');
      return last ? last.getBoundingClientRect().bottom - el.getBoundingClientRect().top : el.clientHeight;
    });
    await page.screenshot({ path: path.join(out, file), clip: { ...box, height: Math.min(box.height, codeHeight + 16) } });
  };
  const shotView = async (viewId, file) => {
    await page.locator(`#view-tabs [data-view="${viewId}"]`).click();
    await page.waitForTimeout(600);
    await page.locator('.debug-pane').screenshot({ path: path.join(out, file) });
  };
  /** 編集モードでサンプルを選び、実行して humanStep を n 回進める */
  const runSample = async (key, humanSteps) => {
    if (await page.locator('#btn-edit').isEnabled()) await page.locator('#btn-edit').click();
    await page.selectOption('#sample-select', key);
    await page.waitForTimeout(300);
    await page.locator('#btn-run').click();
    await page.locator('#btn-human-forward').waitFor({ state: 'visible' });
    for (let i = 0; i < humanSteps; i++) await page.locator('#btn-human-forward').click();
    await page.waitForTimeout(400);
  };

  // ── 編集モード（起動直後の画面） ──
  await page.selectOption('#sample-select', '05_bubble_sort');
  await page.waitForTimeout(400);
  await shot('screen-edit.png');

  // ── 実行モード（バブルソート） ──
  await runSample('05_bubble_sort', 14);
  await page.locator('#btn-expr-forward').click();
  await page.waitForTimeout(400);
  await shot('screen-run.png');
  await page.locator('#step-controls-area').screenshot({ path: path.join(out, 'step-controls.png') });
  await shotCode('code-highlight-line.png');
  await shotView('trace', 'view-trace.png');
  await shotView('exectrace', 'view-exectrace.png');
  await shotView('colorbox', 'view-colorbox.png');
  await shotView('heatmap', 'view-heatmap.png');
  await shotView('controlflow', 'view-controlflow.png');

  // ── 再帰関数（フィボナッチ） ──
  await runSample('01_fibonacci', 9);
  await shotCode('code-highlight-call.png');
  await shotView('state', 'view-callstack.png');
  await shotView('calltree', 'view-calltree.png');
  await shotView('subst', 'view-subst.png');
  await shotView('exprtrace', 'view-exprtrace.png');
  await shotView('lifetime', 'view-lifetime.png');

  // ── ポインタ（C：swap の中で、p・q が main の x・y を指す。C++：参照の a・b が main の x・y を指す） ──
  await runSample(...site.scenes.pointers);
  await shotView('memory', 'view-memory.png');

  // ── 連結リスト（malloc・new の領域を next でつないだところ。解放する前） ──
  await runSample(...site.scenes.list);
  await shotView('memory', 'view-memory-heap.png');
  await shotView('objgraph', 'view-objgraph.png');

  // ── クラス（C++ だけ） ──
  if (site.scenes.cls) {
    await runSample(...site.scenes.cls);
    await shotView('memory', 'view-memory-class.png');
  }

  // ── エラー表示（実行時エラー：配列の範囲の外）：エディタに入力するとカッコが自動で補われるので、誤りのあるコードを読み込む ──
  await page.goto(`${home}?code=samples/manual-error.json`, { waitUntil: 'networkidle' });
  await waitForCode(page, `${home}?code=samples/manual-error.json`);   // XR-011。HAR-025
  await page.locator('#btn-run').click();
  await page.locator('#error-msg:not([hidden])').waitFor();
  await page.locator('#editor-pane').screenshot({ path: path.join(out, 'error.png') });

  // ── 注意と解放し忘れ（コンソールの最初と最後の行）。終わった時点のメモリのビューには、解放し忘れた領域が描かれる ──
  // コンソールは既定の高さだと下へ送られて最初の行（注意）が切れるので、高くしておく（画面が保存する高さ。JSVisualizer の app.js）
  await page.evaluate(() => localStorage.setItem('jsv-console-h', '190'));
  await page.goto(`${home}?code=samples/manual-notice.json`, { waitUntil: 'networkidle' });
  await waitForCode(page, `${home}?code=samples/manual-notice.json`);   // XR-011。HAR-025
  await page.locator('#btn-run').click();
  await page.locator('#btn-end').waitFor({ state: 'visible' });
  await page.locator('#btn-end').click();
  await page.waitForTimeout(300);
  await page.locator('#console-panel').screenshot({ path: path.join(out, 'console-notice.png') });
  await shotView('memory', 'view-memory-leak.png');

  await context.close();
  if (errors.length) throw new Error(`ブラウザのエラー（${lang}）：\n  ${errors.join('\n  ')}`);
}

const only = process.argv[2];
if (only && !SITES[only]) throw new Error(`サイトは ${Object.keys(SITES).join('・')} のどれか`);
await build();
for (const site of Object.values(SITES)) {
  for (const [id, code] of Object.entries(site.extra)) {
    fs.writeFileSync(path.join(WEB_DIR, site.web, `samples/${id}.json`), JSON.stringify({ title: id, code }));
  }
}
const srv = await serveFree({ servedir: WEB_DIR, host: '127.0.0.1', port: PORT });
const ctx = srv.ctx;
PORT = srv.port;
const browser = await chromium.launch({ headless: true });
try {
  for (const id of only ? [only] : Object.keys(SITES)) {
    await captureLang(browser, id, 'ja');
    await captureLang(browser, id, 'en');
    console.log(`✅ スクリーンショットを ${SITES[id].dir}/ja・en に保存しました`);
  }
} finally {
  await browser.close();
  await ctx.dispose();
}
