# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-11-30。Phase 10：型変換の演算子・画面の回帰テストのキャッシュ）

### 今の状態

- **Phase 10（型変換の演算子・`int(x)`・`static_cast<int>(x)`。ADR-015、[phase10-report.md](phase10-report.md)）と HAR-024（画面の回帰テストのキャッシュ）は済み・push・公開済み**（公開したサイトで `27_conversion.cpp` を実行し、エラー 0 件を確かめた）
- HAR-024：比べる相手（HEAD）の記録を `~/.cache/cppvisualizer/test-dom/` に置いて再利用する（利用者の提案）。`npm run test:dom` が 478 秒 → 231 秒。`--no-cache` で撮り直す
- Phase 9 までは push・公開済み
- **台帳 XR-011（利用者の依頼）＝ HAR-025 は済み**：`scripts/lib/page-ready.mjs`（`?code=` のサンプルを読み終えるまで待つ）を 4 か所で使う。テスト・`coverage:check`・`test:dom`（59 本すべて同じ）・わざと壊す確認（mutation、71 通り）は通した。利用者の依頼で push・公開した（テスト・公開とも成功。公開したサイトで `27_conversion.cpp` を実行し、エラー 0 件）。agentic-coding-notes の XR-011 も done にして push した
- ゲート：全テスト・`coverage:check`・`test:dom`（59 本すべて同じ）・わざと壊す確認（mutation、70 通り）は通した
- JavaVisualizer のセッションが同時に作業中のことがある。向こうのリポジトリは書き換えない（ポートのぶつかりは台帳 XR-010。こちらは直した。キャッシュも Java・Py に写すとよい）

### 次のセッションの最初にやること

1. `git status -sb` で、push していないものを確かめる。push・公開は利用者に確認を取ってから
2. 残った課題（phase10-report 4 節）は**保留**（利用者の判断、2026-11-30。授業であまり使わず、書いても「まだ対応していません」で止まる）。次に何をするかは利用者に聞く
3. 台帳の「まだ」の項目（XR-001・003・006・007・008・009・010）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
