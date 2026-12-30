# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-30。台帳 XR-074 の C・C++ の分（未対応を書き間違いのように知らせない。ADR-053）と XR-077（一時ファイルが残る）を作った。前の作業（XR-070・075、0.1.21・0.1.22）は公開まで済みで、handoff-history.md の先頭）

### 今の状態

- **0.1.22 までは済み**：`e97b1db` まで push 済み、Release `cpp-interpreter-v0.1.22`、公開の実行（run 52549874726）成功、`lib/cpp-interpreter-0.1.22.js` が取れる（HTTP 200）。台帳は `baf2bb5` まで push 済み
- **台帳 XR-074（ADR-053）**：Visualizers-papers のセッション経由の依頼（田中さんに、進めると伝えてある）。作ったもの：
  - 名前の表 `src/engine/known-names.js`（`node scripts/gen-known-names.mjs` で gcc・g++ から作る。約 6〜10 秒）、扱わない構文の表 `src/engine/later-syntax.js`、文・宣言・型に展開するマクロの見分け（parse.js の `macroStatementError`）、ヘッダー（標準なら「まだ」、知らない名前は両方の可能性）
  - つづりの誤り（`vectr<int>`・`v.psuh_back`・`std::strng`）は「まだ」と言わない
  - 動くようにしたもの：`using I = int;`、`constexpr`（変数・関数）、C++ の `const int N` の配列の大きさと `case`、`0b101`・`1'000'000`・`0x1.8p3`、`time_t`
  - テスト：tests/unsupported-names.test.js、ADR-053 例 1〜6（直す前は 6 つとも落ちる）、題材 C 39・C++ 74、cpp-compile-errors 10 本、わざと壊す確認（mutation）16 通り
  - 文書：ADR-053、README・マニュアル・library.md 日英、開発計画、反映済みの印 ADR-053
- **台帳 XR-077**：PyVisualizer のセッション経由の依頼（田中さんの指示とのこと）。scripts/lib/c-page.mjs が閉じるときに消し、build.mjs が動いていないプロセスの分を消す。残っていた約 3,800 個は消えた。tests/ui-deep-recursion.test.js の 2 つ目（直す前は落ちる）。済んだら依頼元（`uds:/run/user/1000/cc-socks/94741.sock`）にコミットの番号を返す
- 確認とコミットの状態（2026-12-30。途中で一度クラッシュしたが、ファイルは無事）：**XR-074・XR-077 とも、コミットも push もまだ**（作業ツリーにある）
  - 済み：compare-traces（178 本すべて前と同じ）、tests/unsupported-names.test.js（67 件。このあと 1 件足した分は未確認）
  - 流し直している：test:dom（1 回目はクラッシュでブラウザが閉じて止まった）、わざと壊す確認（mutation。1 回目は 206 通りのうち 3 通りを見逃し、テストと登録を直した）。ログは /tmp/claude-1000/s/555849241331/scratchpad/dom.log・mut.log（終わりに EXIT の行）
  - まだ：`npm run coverage:check -- --defer-alone`（1 回目は parse.js の `return null` 1 行が通っていなかった。`macroStatementError` の形を直した）、そのあと `npm run test:alone`

### 次のセッションの最初にやること

1. `git status -sb` と上の「確認とコミットの状態」を見て、続きをする：残りの確認 → コミット（XR-074 と XR-077 は分ける）→ 台帳 XR-074 を済み・done に、XR-077 の CppVisualizer の行にチェックと番号、XR-070・075 の「push・公開は確認待ち」を 0.1.21 で公開済みに（名指しで add・コミット）→ 依頼元の 2 つのセッションに知らせる
2. 田中さんに確かめること：XR-074・XR-077 の push と公開、単体の版（0.1.23）、台帳の push、ADR-052 の ★1〜★4（案 a）でよいか、サンプルに iomanip・sstream の例を足すか

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
