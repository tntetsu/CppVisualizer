# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-31。台帳 XR-083 と XR-085 の C・C++ の分（ADR-054）を、単体 0.1.24 の公開まで済ませた。main は `6a8de64` まで push 済み）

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
  - **単体 0.1.24 を出す途中**（同じ許可）：版の文字を 0.1.24 に書き換えた（version.js・c/cpp-interpreter.js・lib/example.html・README 日英・library.md 日英と版の表の行。`84c025c` でコミットし、`e3c1402` と一緒に push した。CI の結果待ち）。compare-lib-release は 376 件のうち 14 件だけが違う（足した題材 40〜42・75〜78 の日英。前は動かなかった書き方）。コミット前の確認は 3 つとも通った。**残り**：CI の結果 → Release `cpp-interpreter-v0.1.24`（node scripts/build-lib.mjs --release。前回の手順は handoff-history.md）→ 公開のワークフローを手動で実行 → lib/cpp-interpreter-0.1.24.js が取れるかを確かめる → 台帳の XR-083・XR-085 の「版」の行を書き足す
  - **CI（run 52778133662）が落ちた（2026-12-31）**：テストは全部通り、カバレッジの確認だけが「理由のない行 1 行」（src/lib/interpreter.js の internal-error を返す守りの行）で落ちた。全テストを流して確かめると、この行は手元でも通っていない（エンジンの誤りのときだけ通る）。これまで「通った」と数えられていたのは測り方のぶれ。tests/coverage-allowlist.json に理由を付けて登録し、coverage:check が通ったので `6a8de64` でコミットして push した（main は `6a8de64` まで push 済み）。CI（run 52780852678）は成功。`node scripts/build-lib.mjs --release` で dist/ に 0.1.24 の 4 つを作り（BUILD の commit は `6a8de64`）、Release `cpp-interpreter-v0.1.24`（4 つ、対象 `6a8de64`）を作った。公開の実行（run 52781845635）も成功し、`lib/c-interpreter-0.1.24.js`・`lib/cpp-interpreter-0.1.24.js` が取れる（HTTP 200、dist/ と同じ中身。公開されたファイルで `b ? 'a' : 'b'` が `a` を出す。0.1.23 も残り、C 版・C++ 版のサイトも開ける）。台帳の XR-083・XR-085 の「版」の行を書き足し、`c0e019c` でコミットして push した。**0.1.24 は公開まで済んだ**。この引継ぎの書き足しだけがコミットしていない変更（HAR-028。次の作業のコミットと一緒に出す）
  - 依頼元（Visualizers-papers）への知らせは、セッションが終わっていて届かなかった（内容は台帳に書いてある）。単体の版を出したら、台帳の「版」の行を書き足す

- **ADR-052 の確認とサンプル（2026-12-31、田中さん「１，２OKです」）**：★1〜★4 は案 a のままでよいと確かめた（ADR-052 の状態の行に書いた）。サンプル `samples/cpp/49_format_sstream.cpp`（iomanip / sstream (table, parse)）を足した：samples.json に 1 行、C++ のマニュアル日英のサンプルの数 39 → 40、ADR-052 の「サンプル」の行。出力は g++、変数の状態は gdb と同じ。画面でも確かめた（変数のビューで `in` の読む位置の印 `▸` が進む。長い文字列は表の幅で `…` に切れる）。**コミットしていない**（samples/cpp/49_format_sstream.cpp・samples/cpp/samples.json・manual/cpp/manual.html・manual.en.html・docs/adr/ADR-052-iomanip-sstream.md・この引継ぎ）。coverage:check → test:dom → わざと壊す確認（mutation）を順に流している途中。**次**：通ったら名指しでコミット（メッセージに test:dom の結果を書く）。push・公開は田中さんの許可を取ってから（サンプルは画面に出るので、公開すると C++ 版のサイトの一覧に 1 つ増える。単体の版は変わらない）

### 次のセッションの最初にやること

1. 上のサンプルの確認の結果を見て、コミットする。push・公開の許可を田中さんに尋ねる
2. 台帳 XR-085 は open のまま（JavaVisualizer の分が残る。C・C++ の分は済み）。依頼元（Visualizers-papers）のセッションは終わっていて知らせが届いていない（内容は台帳に書いてある）
3. coverage:check が知らせる「古い登録」（memory.js・parse.js・threads.js・lib/interpreter.js の各 1 行）は測り方のぶれ。外さない（2026-12-31 の CI は lib/interpreter.js の行を通っていないと数えて落ちた）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
