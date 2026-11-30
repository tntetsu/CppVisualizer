# HAR-017: 画面の回帰テストが終わったあとも、配信のサーバーが残っていた

- 日付: 2026-11-30
- 状態: 済み

## 起きたこと

Phase 5d で `npm run test:dom` を C++ 版にも広げたあと、`npm run test:dom 2>&1 | tail -36` が 10 分を過ぎても終わらなかった。C 版だけのときはすぐ終わっていたので、利用者から、何か良くないことが起きていないかと問われた。

調べると、比べる処理そのものは 3 分ほどで終わり、印（`.harness/test-dom.json`）も書かれていた。終わらなかったのはパイプのほうだった：

- `capture-dom.mjs` は、配信のサーバー（esbuild の `context().serve()`）を止めずに `process.exit` で抜けていた
- 親が抜けたあとも esbuild のプロセスが残り（親は init に替わる）、ポート 8129・8130 と、受け継いだ標準出力のパイプを握ったままだった
- そのため `| tail` が入力の終わりを受け取れず、コマンドが終わらないように見えた。次の `npm run test:dom` も「address already in use」で止まった

C 版だけのときに起きなかったのは、たまたま esbuild が先に終わっていたためと思われる（いつ残るかは決まらない）。同じ作りの `scripts/lib/site-dom-compare.mjs`（Python・Java 版の画面の比較）と `scripts/lib/js-dom-compare.mjs`（JS 版の画面の比較。下のテストで見つけた）にもあった。

## 変えた仕組み

1. `capture-dom.mjs`・`site-dom-compare.mjs`・`js-dom-compare.mjs`：作った esbuild の context を覚えておき、抜ける前に `dispose()` で止める
2. `tests/harness.test.js`：`scripts/` の中で `esbuild.context(` を使うスクリプトは、どれも `.dispose()` を呼ぶこと（`build.mjs --serve` は、手で止めるまで配信するのが役目なので除く）

## 確かめ方

- 直したあとの `npm run test:dom` が終わったとき、ポート 8129・8130 を使うプロセスが残っていないこと（`ss -ltnp`）
- テストは、`capture-dom.mjs` の `dispose` を消すと失敗する（わざと壊す確認（mutation）`scripts/mutation-check.mjs` にも足した）

## 教訓

「遅い」と見えたときは、処理が遅いのか、終わったのに抜けられないのかを分けて調べる（印の時刻・残っているプロセス・ポート）。子のプロセスを作る道具（サーバー・ブラウザ）は、抜ける前に必ず止める。
