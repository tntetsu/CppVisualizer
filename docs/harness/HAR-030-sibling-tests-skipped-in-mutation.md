# HAR-030：わざと壊す確認の一時的な作業ツリーから台帳が見えず、台帳を使う文書のテストが飛ばされていた（台帳 XR-014）

- 日付：2026-12-01
- 状態：済み（このリポジトリ）。JavaVisualizer・PyVisualizer の写しは台帳 XR-014

## 起きた失敗

GoVisualizer の段階 S で、このリポジトリの `tests/docs.test.js` を写してわざと壊す確認（mutation）を流したところ、壊し方を見逃した（GoVisualizer の HAR-001）。

`tests/docs.test.js` は台帳を `ROOT/../agentic-coding-notes/cross-repo` で探し、なければテストを飛ばす（CI・ほかの PC のため）。わざと壊す確認は `/tmp` の下に一時的な作業ツリーを作ってテストを流すので、`/tmp/../agentic-coding-notes` は見つからず、台帳を使う 2 つのテスト（文書の台帳の番号が台帳にある・台帳の一覧が項目と合う）が毎回飛ばされて「通った」ことになっていた。このリポジトリには、そのテストを見張る壊し方がなかったので、表に出ていなかった。

直す前に、「台帳にない番号（XR-999）を引継ぎに書く」壊し方を足して流し、見逃すことを確かめた。

## 変えた仕組み

- `tests/docs.test.js` が、台帳を `git rev-parse --git-common-dir`（git の本体の作業ツリー）の隣で探す。一時的な作業ツリーからも本物の台帳が見える
- `scripts/mutation-check.mjs` に「文書：台帳にない番号（XR-NNN）を引継ぎに書く」

## 確かめ方

直す前は上の壊し方を見逃し、直した後は見つける（`npm run mutation:check -- 台帳にない番号`）。全部の `npm run mutation:check` も通る。
