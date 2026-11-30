# HAR-016: 他のリポジトリに回した課題を、報告書に書くだけで終わらせない（台帳・SessionStart の hook・テスト）

- 日付: 2026-11-30
- 種類: 仕組みの追加（利用者の提案）と、hook の判定の誤りの修正

## 起きたこと

1. **他のリポジトリに回した課題が、報告書・ADR の一文で終わっていた**：配列タブの作業（ADR-008）で、構造体の配列のマスが大きすぎる問題を見つけた。
   直すと JS 版の画面にも及ぶので、ADR に「別に決める」と書いて見送った。Phase 1 から同じ形の見送りが 6 件あった（静的な領域の欄・
   HEAP の箱の番号・PyVisualizer の道具のぶれなど）。どれも、次のセッションがその報告書を読まない限り思い出されない
2. **hook が、heredoc で書いたコミットのメッセージの「test:dom」を読んでいなかった**：`git commit -F - <<'EOF' … EOF` のメッセージに
   「test:dom：…」と書いても、表示の違いの理由がないとして止めた。hook は heredoc の中身を取り除いてから調べる（HAR-010。中身は文書でコマンドではない）が、
   メッセージを探すのにも取り除いたあとのコマンドを使っていた

## 変えた仕組み

- **台帳**：`../agentic-coding-notes/cross-repo/`（全体を見るノートのリポジトリ）。1 件 1 ファイル（`XR-NNN-*.md`）で、先頭に
  `owner`（直す先）・`from`・`repos`（見せるリポジトリ）・`status`。書き方は台帳の `README.md`。最初に 7 件を載せた（XR-001〜007。済みが 2 件）。
  このリポジトリのセッションが台帳に書けるよう、`.claude/settings.json` の `permissions.additionalDirectories` に台帳だけを足した
- **セッションの始まりに見せる**：SessionStart の hook `.claude/hooks/cross-repo-ledger.py` が、`repos` に CppVisualizer がある `open` の項目を一覧で出す。
  台帳がなければ何も出さない
- **書き忘れを止める**：`tests/docs.test.js`。報告書・ADR の「残った課題」「影響」の節で、他のリポジトリ（画面・共通コア・兄弟）に触れる行は、
  台帳の番号（`XR-NNN`）か「このリポジトリで直す」を書く。文書が参照する番号が台帳にあることも調べる（台帳は非公開なので、手元にあるときだけ。CI では飛ばす）
- **hook の修正**：`commit-gate.py` は、メッセージの「test:dom」を heredoc を取り除く前のコマンドで探す
- わざと壊す確認に 3 通り足した（台帳の番号のない課題・済みの項目を見せる・heredoc のメッセージを読まない）

## 確かめ方

- `tests/harness.test.js`：一時ディレクトリの台帳で、関係する `open` の項目だけが出ること、台帳がなければ何も出ないこと。heredoc のメッセージの「test:dom」で通り、ないと止まること
- `tests/docs.test.js`：番号を書き足す前の報告書・ADR で失敗した（6 行）
- `npm run mutation:check`

## 追記（2026-11-30）：一覧

利用者から、台帳に一覧が欲しいと言われた。手で書く一覧は古くなるので、各項目のファイルの先頭（`id`・`title`・`owner`・`status`・`found`）から作るスクリプト `../agentic-coding-notes/cross-repo/index.mjs` を置き、台帳の README.md の印の間に書き込むようにした（まだの項目を先に）。項目を足した・閉じたら `node cross-repo/index.mjs` を流す。`tests/docs.test.js` が、一覧が項目のファイルと合っているかを調べる（台帳が手元にあるときだけ）。項目の状態を書き換えると失敗することを確かめた。
