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
- **台帳 XR-077**：PyVisualizer のセッション経由の依頼（田中さんの指示とのこと）。scripts/lib/c-page.mjs が閉じるときに消し、build.mjs が動いていないプロセスの分を消す。残っていた約 3,800 個は消えた。tests/ui-deep-recursion.test.js の 2 つ目（直す前は落ちる）
- **コミットした（push・公開は許可ずみで、これから）**：XR-077 は `0536eed`、XR-074 は `95f3c9a`。確認はすべて通った：coverage:check（理由のない行 0）、test:dom（67 本・4757 件すべて同じ）、わざと壊す確認（mutation。変わった通りをすべて検出）、test:alone、compare-traces（178 本すべて同じ）
- **台帳**：XR-074 を done、XR-077 の CppVisualizer にチェック、XR-070・075 を「公開まで済み」に。`../agentic-coding-notes` に `62ed2c3` でコミットし、push した。XR-074 の依頼元（Visualizers-papers）には知らせを送った。XR-077 の依頼元（PyVisualizer）のセッションは終わっていて届かなかった（番号は台帳に書いてある）
- **単体 0.1.23**：田中さんの許可「プッシュ・公開と単体 0.1.23、台帳の push もお願いします」（2026-12-30）。版の文字を README・library.md 日英・lib/example.html・src/lib/ で 0.1.23 に書き換えた。コミット前の確認（coverage:check・test:dom・わざと壊す確認（mutation）・test:alone・compare-lib-release）はすべて通った（0.1.22 との違いは、足した題材 39・74 の 4 件だけ）。push・Release・公開は「次にやること」の 1

### 次のセッションの最初にやること

1. 版上げのコミットの `git push origin <コミット>:main` → CI の成功 → `node scripts/build-lib.mjs --release` → Release `cpp-interpreter-v0.1.23` → 公開のワークフローを手動で実行 → `lib/cpp-interpreter-0.1.23.js` が取れるか確かめる（許可ずみ。公開の実行中は push しない）
2. 田中さんに確かめること：ADR-052 の ★1〜★4（案 a）でよいか、サンプルに iomanip・sstream の例を足すか

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
