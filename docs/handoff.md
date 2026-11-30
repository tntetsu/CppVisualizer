# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-11-30。Phase 9：関数オブジェクト）

### 今の状態

- **Phase 9（`operator()`。ADR-014、[phase9-report.md](phase9-report.md)）は済み・push・公開済み**（公開したサイトで `26_functor.cpp` を実行し、エラー 0 件を確かめた）
- 途中で直したこと：g++ の文面の `bool`（`_Bool` と書いていた）、HAR-022（文書だけのコミット `336f4c1` で CI が失敗していた。文書を変えたコミットの前に hook が文書のテストを流す。Phase 9 の push で CI は直った）、HAR-023（道具のポートがふさがっていたら次のポートを使う。利用者の指摘）
- ゲート：全テスト・`coverage:check`・`test:dom`（59 本すべて同じ）・わざと壊す確認（mutation、68 通り）は通した
- **JavaVisualizer のセッションが同時に作業中**（ハーネスを写している）。向こうのリポジトリは書き換えない。ポートのぶつかりは台帳 XR-010（こちらの側は直した。向こうも `serve-free.mjs` を写せば直る）
- agentic-coding-notes：台帳 XR-010 も push 済み

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）で、push していないものを確かめる。push・公開は利用者に確認を取ってから
2. 残った課題（phase9-report 5 節）：型変換の演算子、フィールドを書き換える関数オブジェクトを sort に渡すこと
3. 台帳の「まだ」の項目（XR-001・003・006・007・008・009・010）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
