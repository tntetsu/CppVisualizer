# HAR-032：共有のリポジトリで、出ていくコミットを確かめずに push し、ほかのセッションのコミットまで push した

- 日付：2026-12-02
- 状態：済み（このリポジトリ）

## 起きた失敗

利用者に「コミット・プッシュ」を頼まれ、agentic-coding-notes を次の 1 つのコマンドで push した。

```
cd ../agentic-coding-notes && git status -sb | head -1 && git log --oneline -4 && git push 2>&1 | tail -1
```

自分の台帳のコミット（`d8c97b1`）は、別のセッションがすでに push していた。出ていったのは、GoVisualizer のセッションがコミットして、まだ push していなかったコミット（`ee30508`、XR-019 の書き足し）だった。出ていくコミットの一覧（`ahead 1` と log）は同じコマンドの中で出たので、見たときにはもう push が済んでいた。中身は台帳の文書だけだったが、向こうのセッションの利用者の確認なしに出したことになる。

共有のリポジトリ（agentic-coding-notes・作業ブランチの worktree）には、ほかのセッションのコミットもある（HAR-029 は add の側を止めたが、push の側はなかった）。

## 変えた仕組み

- `.claude/hooks/command-guard.py`：このリポジトリの外での `git push` を、ほかのコマンド（`cd` を除く）とつなぐと止める。push だけのコマンドなら、確かめるときの理由に、出ていくコミット（`git log --oneline @{u}..HEAD`）の一覧を出す
- `tests/harness.test.js` に、上のコマンドを含む例。わざと壊す確認（mutation）に 1 通り
- CLAUDE.md の「他のリポジトリの参照と更新」に 1 文

## 確かめ方

直す前の hook では新しいテストが失敗し、直した後は通る。`npm run mutation:check -- 共有のリポジトリの push` が見つける。
