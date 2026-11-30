# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-11-30。Phase 8 の公開・式評価の行・コンテキストの層の仕組み）

### 今の状態

- Phase 8 は push・公開済み（公開したサイトで `25_ref_return.cpp` を実行し、エラー 0 件を確かめた）
- `3845b0e`（式評価で参照を返す呼び出しの行を出す。ADR-013 の追記・例 4。引継ぎの Stop の hook。HAR-020）と、そのあとのコンテキストの層のコミットは push 済み。利用者の依頼で、ワークフローを手動で実行して公開した（結果は phase8-report の追記）
- コンテキストの層（07 章の C2・C4。利用者の依頼）：正の文書の表 [sources-of-truth.md](sources-of-truth.md)、ADR の写し 8 つの「反映済みの印」（いま ADR-013）、引継ぎの過去の節を [handoff-history.md](handoff-history.md) へ、CLAUDE.md のステータスを短く。上限と印は `tests/docs.test.js`（HAR-021）
- agentic-coding-notes の 07 章：2 節の表に 2026-11-30 の書き添え、2.1 節（CppVisualizer の再点検）を足した
- 利用者の依頼で、JavaVisualizer・PyVisualizer を同じ成熟度にする計画を、それぞれの `docs/harness-plan.md` に書いた（CLAUDE.md から指す）。実施は、それぞれのリポジトリで起動したセッションで（Java が先）。このリポジトリのハーネスが正で、向こうは写し（[sources-of-truth.md](sources-of-truth.md) の 1 節）
- 4 つのリポジトリ（このリポジトリ・agentic-coding-notes・JavaVisualizer・PyVisualizer）とも、利用者の依頼で push した
- 利用者の確認（2026-11-30）：他のリポジトリは参照は自由、更新は許可があれば可、稼働中の 3 つの main は不可、コード・テスト・CI はそのリポジトリのセッションで。正は agentic-coding-notes の `docs/projects-map.md`、要点を 11 のリポジトリの CLAUDE.md の「リポジトリ全体の地図」の節に写した（稼働中の 3 つの main には書いていない）
- 利用者の決定（2026-11-30）：PyVisualizer の公開を手動の実行だけにそろえる（Py のセッションで実施）。ハーネスは学期中は写し、学期後に共有の置き場を agentic-coding-notes に作る（台帳 XR-009）。両方の計画書の 5 節に書いた
- ゲート：全テスト・`coverage:check`・`test:dom`・わざと壊す確認（mutation、65 通り）は通した

### 次のセッションの最初にやること

1. `git status -sb` で、push していないものを確かめる。push・公開は利用者に確認を取ってから
2. **ADR を足したら**、[sources-of-truth.md](sources-of-truth.md) の 2 節の写しを読み、追いつかせて印を上げる（テストが失敗して知らせる）
3. 残った課題（phase8-report 4 節）：`operator()`（関数オブジェクト。gdb の道具はいまラムダ式と見なしている）・型変換の演算子
4. 台帳の「まだ」の項目（XR-001・003・006・007・008）。どれも直す先が JSVisualizer の作業ブランチで、その場で決めない（利用者に聞く）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
