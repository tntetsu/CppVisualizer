/**
 * page-ready.mjs — ?code= でサンプルを指定したページを、サンプルを読み終えてから操作する（台帳 XR-011。HAR-025）
 *
 * 画面は ?code= のサンプルを fetch で読み込み、読み終えるとサンプルの選択欄（#sample-select）を無効にして、コードを入れる
 * （JSVisualizer の src/core/exercise-source.js。2026-08-12 から）。networkidle のすぐあとに実行ボタンを押すと、読み込みより先に
 * 押して、既定のサンプルを実行することがある（JavaVisualizer の test:dom で、ソースを変えていないのに 3 本の表示が変わった）。
 * 読み込みに失敗すると選択欄は無効にならないので、時間を区切り、分かる文面で止める。
 */
export async function waitForCode(page, url, { timeout = 15000 } = {}) {
  if (!new URL(url).searchParams.has('code')) return;
  try {
    await page.waitForFunction(() => document.querySelector('#sample-select')?.disabled === true, null, { timeout });
  } catch {
    const msg = await page.evaluate(() => document.querySelector('#error-msg')?.textContent?.trim() ?? '').catch(() => '');
    throw new Error(`?code= のサンプルを読み終えませんでした（${url}${msg ? `。画面の表示：${msg}` : ''}）`);
  }
}
