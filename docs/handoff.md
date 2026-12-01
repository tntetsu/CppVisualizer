# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-01。台帳の課題 XR-011・010・012）

### 今の状態

- Phase 10（型変換の演算子）・HAR-024（画面の回帰テストのキャッシュ）・HAR-025（台帳 XR-011：`?code=` のサンプルを読み終えるまで待つ）は push・公開済み
- 台帳 XR-010（ポートのぶつかり）：3 つのリポジトリとも済み。このセッションで、画面の回帰テストを 2 つ同時に流して両方通ることを確かめ、台帳に書いた（push 済み）
- **台帳 XR-012（利用者の依頼）＝ HAR-026 は済み・push 済み**：運用中のリポジトリを守る hook が、兄弟のタグの一覧（`git -C ../JSInterpreter tag -l`）と heredoc の中身を止めていた。PyVisualizer の直しを写した。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、73 通り）は通した（画面は変えていないので `test:dom` は要らない）。台帳の XR-012 は、JavaVisualizer の側がまだなので「まだ」のまま（agentic-coding-notes も push 済み）
- JavaVisualizer・PyVisualizer のセッションが同時に作業中のことがある。向こうのリポジトリは書き換えない。agentic-coding-notes は共有なので、push の前に `git pull`
- **HAR-027（利用者の依頼）は済み・push 済み**（CI 成功）：セッションの始まりに、この「0. 最新」の節を見せる SessionStart の hook `handoff-show.py`（JavaVisualizer の HAR-007 を写した）。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、74 通り）は通した

- **台帳 XR-007・XR-006（利用者の依頼）は済み・push・公開済み**（このリポジトリ・画面の作業ブランチ `../JSVisualizer-multilang`（`d407297`・`e03a5c2`）・タグ `multilang-2026.12.01`・agentic-coding-notes。公開したサイトで、`19_linked_list` の HEAP が `#0 value:1` から順に並ぶこと、`11_sort_structs` の配列のマスが 194px なこと、エラー 0 件を確かめた）
  - XR-007：配列タブの構造体のマスを、描く文字の幅に（450px → 190px ほど）。XR-006：HEAP の箱の番号を確保した順に（C の言語プロファイルの `heapOrder`）
  - ゲート：`check-siblings --all`（JS・Python・Java は変わらない）、全テスト・`coverage:check`・`test:dom`（12 本で HEAP の箱の番号だけが変わった。意図した違い）・わざと壊す確認（74 通り）。マニュアルのメモリの画像 4 枚を撮り直した
  - CI の `VISUALIZER_REF` と CLAUDE.md の「最新」を `multilang-2026.12.01` に上げた（タグも push 済み。CI は成功）
  - 気づいたこと：マニュアルの画像を撮り直すと、C++ 版の式評価の画像（`view-exprtrace`）で、表が途中で切れた姿が写った（HAR-025 で撮るタイミングが変わったためと思われる）。今回は元の画像を残した。直すかは利用者に聞く
  - 決まり：作業ブランチの worktree は、各言語のセッションから各言語の手順で変える（地図とこのリポジトリの CLAUDE.md に書いた。ほかのリポジトリの CLAUDE.md の写しは、それぞれのセッションで）

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）で、push していないものを確かめる。push・公開は利用者に確認を取ってから
2. 残った課題（phase10-report 4 節）は保留（利用者の判断）。次に何をするかは利用者に聞く
3. 台帳の「まだ」の項目（XR-001・003・006・007・008・009・012）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
