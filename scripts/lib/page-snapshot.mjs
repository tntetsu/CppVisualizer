/**
 * page-snapshot.mjs — 画面の回帰テストで、1 つの場面の表示を取り込む（ブラウザの中で動く関数。page.evaluate に渡す）
 *
 * 実行トレースの図は、画面に入った行だけあとから描かれる（IntersectionObserver）。どの行に入っているかは
 * 取り込む時刻とスクロールで変わるので、中身を空にして比べる。同じ図は「配列」タブで比べる（HAR-013）。
 * capture-dom.mjs（C の画面）と site-dom-compare.mjs（兄弟の画面）が使う。
 */
export function pageSnapshot() {
  const view = document.querySelector('#view-container')?.cloneNode(true);
  for (const el of view?.querySelectorAll('.et-diag-scroll[data-row]') ?? []) {
    el.innerHTML = '';
    el.removeAttribute('style');
  }
  return {
    view: view?.innerHTML ?? '',
    console: document.querySelector('#console-panel')?.innerText ?? '',
    counter: document.querySelector('#step-counter')?.textContent ?? '',
    error: document.querySelector('#error-msg')?.hidden ? '' : document.querySelector('#error-msg')?.innerText ?? '',
    code: document.querySelector('#code-display')?.innerHTML ?? '',
  };
}
