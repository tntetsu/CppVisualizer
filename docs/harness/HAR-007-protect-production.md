# HAR-007: 「運用中の main に触らない」を、文章でなく仕組みで強制する

- 日付: 2026-11-27
- 状態: 済み

## きっかけ

JSVisualizer の main への push は、その日のうちに授業の学生の画面を変える（BhvVisualizer が公開版を埋め込んでいる）。CLAUDE.md に「JSInterpreter・JSVisualizer・BhvVisualizer の main には触らない」と書いていたが、文章だけだった。CppVisualizer の作業では、画面（JSVisualizer の作業ブランチ `../JSVisualizer-multilang`）を日常的に変えるので、隣の `../JSVisualizer`（main）を取り違える危険がある。

## 変えた仕組み

PreToolUse の hook [`.claude/hooks/protect-production.py`](../../.claude/hooks/protect-production.py)：

- `../JSVisualizer`・`../JSInterpreter`・`../BhvVisualizer` のファイルの Edit・Write・NotebookEdit を止める
- Bash では、コマンドを区切り、`cd` で移った先を追って、そこを書き換えるもの（その中での git の commit・push・checkout・merge など、書き込む先がその中の rm・cp・mv・sed -i・リダイレクト・tee、その中での npm install）を止める
- 読むだけのコマンド・作業ブランチの worktree（`-multilang`・`-core`）・`JSVisualizer-articles` などは通す

止めたときは、作業ブランチの worktree に足すことを返す。学期後にマージするときは、利用者が自分で操作する。

## 確かめ方

`tests/harness.test.js`（止める例・通す例を並べたテスト）。
