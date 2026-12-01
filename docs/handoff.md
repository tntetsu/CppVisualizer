# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-01。台帳の課題 XR-011・010・012）

### 今の状態

- Phase 10（型変換の演算子）・HAR-024（画面の回帰テストのキャッシュ）・HAR-025（台帳 XR-011：`?code=` のサンプルを読み終えるまで待つ）は push・公開済み
- 台帳 XR-010（ポートのぶつかり）：3 つのリポジトリとも済み。このセッションで、画面の回帰テストを 2 つ同時に流して両方通ることを確かめ、台帳に書いた（push 済み）
- **台帳 XR-012（利用者の依頼）＝ HAR-026 は済み・コミット済み。push はまだ（HAR-027 と一緒に）**：運用中のリポジトリを守る hook が、兄弟のタグの一覧（`git -C ../JSInterpreter tag -l`）と heredoc の中身を止めていた。PyVisualizer の直しを写した。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、73 通り）は通した（画面は変えていないので `test:dom` は要らない）。台帳の XR-012 は、JavaVisualizer の側がまだなので「まだ」のまま（agentic-coding-notes でコミット済み、push はまだ）
- JavaVisualizer・PyVisualizer のセッションが同時に作業中のことがある。向こうのリポジトリは書き換えない。agentic-coding-notes は共有なので、push の前に `git pull`
- **HAR-027（利用者の依頼）は済み・コミット済み。push はまだ**：セッションの始まりに、この「0. 最新」の節を見せる SessionStart の hook `handoff-show.py`（JavaVisualizer の HAR-007 を写した）。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、74 通り）は通した

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）で、push していないものを確かめる。push・公開は利用者に確認を取ってから
2. 残った課題（phase10-report 4 節）は保留（利用者の判断）。次に何をするかは利用者に聞く
3. 台帳の「まだ」の項目（XR-001・003・006・007・008・009・012）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
