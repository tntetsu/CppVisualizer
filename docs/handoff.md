# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-30。台帳 XR-083 と XR-085 の C・C++ の分（ADR-054）を作ってコミットした（`e3c1402`。push・公開は許可待ち）。その前の XR-074・XR-077・単体 0.1.23 は公開まで済み）

### 今の状態

- **0.1.22 までは済み**：`e97b1db` まで push 済み、Release `cpp-interpreter-v0.1.22`、公開の実行（run 52549874726）成功、`lib/cpp-interpreter-0.1.22.js` が取れる（HTTP 200）。台帳は `baf2bb5` まで push 済み
- **台帳 XR-074（ADR-053）**：Visualizers-papers のセッション経由の依頼（田中さんに、進めると伝えてある）。作ったもの：
  - 名前の表 `src/engine/known-names.js`（`node scripts/gen-known-names.mjs` で gcc・g++ から作る。約 6〜10 秒）、扱わない構文の表 `src/engine/later-syntax.js`、文・宣言・型に展開するマクロの見分け（parse.js の `macroStatementError`）、ヘッダー（標準なら「まだ」、知らない名前は両方の可能性）
  - つづりの誤り（`vectr<int>`・`v.psuh_back`・`std::strng`）は「まだ」と言わない
  - 動くようにしたもの：`using I = int;`、`constexpr`（変数・関数）、C++ の `const int N` の配列の大きさと `case`、`0b101`・`1'000'000`・`0x1.8p3`、`time_t`
  - テスト：tests/unsupported-names.test.js、ADR-053 例 1〜6（直す前は 6 つとも落ちる）、題材 C 39・C++ 74、cpp-compile-errors 10 本、わざと壊す確認（mutation）16 通り
  - 文書：ADR-053、README・マニュアル・library.md 日英、開発計画、反映済みの印 ADR-053
- **台帳 XR-077**：PyVisualizer のセッション経由の依頼（田中さんの指示とのこと）。scripts/lib/c-page.mjs が閉じるときに消し、build.mjs が動いていないプロセスの分を消す。残っていた約 3,800 個は消えた。tests/ui-deep-recursion.test.js の 2 つ目（直す前は落ちる）
- **コミット・push した**：XR-077 は `0536eed`、XR-074 は `95f3c9a`。確認はすべて通った：coverage:check（理由のない行 0）、test:dom（67 本・4757 件すべて同じ）、わざと壊す確認（mutation。変わった通りをすべて検出）、test:alone、compare-traces（178 本すべて同じ）
- **台帳**：XR-074 を done、XR-077 の CppVisualizer にチェック、XR-070・075 を「公開まで済み」に。`../agentic-coding-notes` に `62ed2c3` でコミットし、push した。XR-074 の依頼元（Visualizers-papers）には知らせを送った。XR-077 の依頼元（PyVisualizer）のセッションは終わっていて届かなかった（番号は台帳に書いてある）
- **単体 0.1.23**：田中さんの許可「プッシュ・公開と単体 0.1.23、台帳の push もお願いします」（2026-12-30）。版の文字を README・library.md 日英・lib/example.html・src/lib/ で 0.1.23 に書き換えた。コミット前の確認（coverage:check・test:dom・わざと壊す確認（mutation）・test:alone・compare-lib-release）はすべて通った（0.1.22 との違いは、足した題材 39・74 の 4 件だけ）。`c8dc278` まで push し、CI（run 52662567795）は成功、Release `cpp-interpreter-v0.1.23` を作った。公開の実行（run 52663448697）も成功し、`lib/cpp-interpreter-0.1.23.js` が取れる（HTTP 200、手元の配布物と同じ中身）

- **台帳 XR-083 と XR-085 の C・C++ の分（ADR-054）**：Visualizers-papers のセッション経由の依頼（田中さんの指示とのこと）。**`e3c1402` でコミットした。push・公開・単体の版上げはしていない（田中さんの許可待ち）**
  - 違う答えになるもの：C++ の `b ? 'a' : 'b'`（char のまま）、C の `pow(1, 無限大)`
  - 動くようにした（C）：`~変数`、`#define TRUE`・`FALSE`、`const char *const *n`、`D(D(1))`、内側の波かっこの省略、数学関数 12 個（asin など）、`\u00e9`
  - 動くようにした（C++）：`vector<std::string> v{…}`・入れ子、`p<std::string>(s)`、参照の引数の既定値、プロトタイプの既定値、テンプレートの `operator<<`、public と private の同じ名前の関数、`string += 数`、ブロックの中の `using namespace std;`、名前のない引数、`enum` の名前の型、`T(2.0)`、`std::` のない `distance(v.begin(), v.end())`
  - 「まだ」と知らせる：C の関数の中の関数・`#if`／`#ifdef` のせいの構文エラー・`strcasecmp`・`__builtin_…`、C++ の `throw new std::runtime_error`・クラスの中の `typedef enum`・`auto v = {1, 2, 3}`、ASCII でない名前
  - テスト：題材 tests/cases/40〜42・tests/cpp-cases/75〜79、tests/unsupported/ 9 本、誤りの題材 4 本、ADR-054 例 1〜9（直す前は 9 つとも落ちる）、わざと壊す確認（mutation）28 通り。gdb の道具（tests/tools/trace_states.py）でテンプレートの演算子の名前をそろえた
  - 確認：coverage:check（理由のない行 0）、test:dom（67 本・4757 件すべて同じ）、わざと壊す確認（mutation。変わった 232 通りをすべて検出）、test:alone。compare-traces は流していない（評価器の形は変えていない。サンプルの表示は test:dom で同じ）
  - 途中で 2 度セッションがクラッシュした（JavaVisualizer・GoVisualizer のセッションの重い確認と重なっていた。メモリ不足の疑いで、断定はできていない）。そのあとは重い確認を 1 つずつ流した
  - **台帳**：XR-083 を done に、XR-085 に C・C++ の済んだ分を書き、一覧を作り直した。`22bea4b` でコミットし、push した（田中さんの許可「プッシュ・公開と単体 0.1.24、台帳のコミット・push もお願いします」2026-12-31）
  - **単体 0.1.24 を出す途中**（同じ許可）：版の文字を 0.1.24 に書き換えた（version.js・c/cpp-interpreter.js・lib/example.html・README 日英・library.md 日英と版の表の行。**コミット前**）。compare-lib-release は 376 件のうち 14 件だけが違う（足した題材 40〜42・75〜78 の日英。前は動かなかった書き方）。**コミット前の確認（coverage:check → test:dom → わざと壊す確認（mutation））をバックグラウンドで順に流している**。通ったら：コミット（lib: インタープリター単体を 0.1.24 に）→ `git log --oneline @{u}..HEAD` で e3c1402 と版のコミットだけかを見る → 名指しの push → CI の結果 → Release `cpp-interpreter-v0.1.24`（node scripts/build-lib.mjs --release。前回の手順は handoff-history.md）→ 公開のワークフローを手動で実行 → lib/cpp-interpreter-0.1.24.js が取れるかを確かめる → 台帳の XR-083・XR-085 の「版」の行を書き足す
  - 依頼元（Visualizers-papers）への知らせは、セッションが終わっていて届かなかった（内容は台帳に書いてある）。単体の版を出したら、台帳の「版」の行を書き足す

### 次のセッションの最初にやること

1. 田中さんの許可を取ること：(a) `e3c1402` の push と公開、インタープリター単体 0.1.24、(b) 台帳の 3 ファイル（cross-repo/README.md・XR-083・XR-085）のコミットと push。許可が出たら、いつもの手順（版の文字の書き換え → 確認 → 名指しの push → CI → Release → 公開の実行）で進める
2. 田中さんに確かめること：ADR-052 の ★1〜★4（案 a）でよいか、サンプルに iomanip・sstream の例を足すか

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
