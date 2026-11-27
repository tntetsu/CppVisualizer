# HAR-012: わざと壊す確認が、ステージしたファイルの移動を作業ツリーに写していなかった

- 日付: 2026-11-27
- 状態: 済み

## 起きたこと

Phase 2 で `tests/stricter/` の 5 つのファイルを `git mv` で `tests/unsupported/` に移したあと、`npm run mutation:check` が「壊す前から `tests/docs.test.js` が失敗している」で止まった。手元では `tests/docs.test.js` は通る。

わざと壊す確認は、HEAD の作業ツリーを作り、作業中の変更を `git ls-files -mo`（変更したファイルと未追跡のファイル）で選んで写していた。この一覧には**ステージした追加（`git mv` の新しい場所・`git add` した新しいファイル）が入らず、削除も扱えない**。作業ツリーには `tests/unsupported/` がなく、古い場所のファイル（`tests/stricter/` の下の vla.c など）が残っていたので、ADR が指すファイルがないとして文書のテストが落ちた。止まってくれたので気づけたが、写し漏れたのがテストのファイルなら、確認が黙って古いテストで通っていた。

## 変えた仕組み

- 写すファイルと消すファイルを決める部分を `scripts/lib/worktree-overlay.mjs`（`overlayFiles`）に切り出した。`git diff --name-only --no-renames HEAD`（ステージ済み・未ステージの変更、移動は古い場所と新しい場所の両方）と、未追跡のファイル。手元にあるものは写し、ないものは作業ツリーから消す
- `scripts/mutation-check.mjs` はこれを使う

## 確かめ方

- `tests/harness.test.js`：一時的な git のリポジトリで、ステージした移動・削除・追加、未ステージの変更、未追跡のファイルを作り、写す・消す一覧がすべて正しいこと
- 同じ状態（`git mv` したまま）で `npm run mutation:check` を流し直し、通ることを確かめた

## 教訓

「作業中の変更」の取り出し方は、変更の種類（変更・追加・削除・移動、ステージの前後）をすべて並べて確かめる。ほかのスクリプト（`harness-stamp.mjs` は `ls-files -co` でステージ済みの追加を含む。`capture-dom.mjs` などは HEAD をそのまま使う）には同じ誤りはなかった。
