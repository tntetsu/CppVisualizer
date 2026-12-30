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
- **コミット・push した**：XR-077 は `0536eed`、XR-074 は `95f3c9a`。確認はすべて通った：coverage:check（理由のない行 0）、test:dom（67 本・4757 件すべて同じ）、わざと壊す確認（mutation。変わった通りをすべて検出）、test:alone、compare-traces（178 本すべて同じ）
- **台帳**：XR-074 を done、XR-077 の CppVisualizer にチェック、XR-070・075 を「公開まで済み」に。`../agentic-coding-notes` に `62ed2c3` でコミットし、push した。XR-074 の依頼元（Visualizers-papers）には知らせを送った。XR-077 の依頼元（PyVisualizer）のセッションは終わっていて届かなかった（番号は台帳に書いてある）
- **単体 0.1.23**：田中さんの許可「プッシュ・公開と単体 0.1.23、台帳の push もお願いします」（2026-12-30）。版の文字を README・library.md 日英・lib/example.html・src/lib/ で 0.1.23 に書き換えた。コミット前の確認（coverage:check・test:dom・わざと壊す確認（mutation）・test:alone・compare-lib-release）はすべて通った（0.1.22 との違いは、足した題材 39・74 の 4 件だけ）。`c8dc278` まで push し、CI（run 52662567795）は成功、Release `cpp-interpreter-v0.1.23` を作った。公開の実行（run 52663448697）も成功し、`lib/cpp-interpreter-0.1.23.js` が取れる（HTTP 200、手元の配布物と同じ中身）

- **作業中（2026-12-30、コミットしていない）：台帳 XR-083 と XR-085 の C・C++ の分**（Visualizers-papers のセッション経由の依頼。田中さんの指示とのこと）。途中でセッションが 1 度クラッシュした。変更は作業ツリーにある（src/engine/ の builtins.js・check.js・lexer.js・parse.js）。テスト・文書・確認（coverage:check・test:dom・わざと壊す確認（mutation））はまだ
  - XR-083 は 12 項目すべて、手元の例で本物（gcc・g++）と同じ結果になった：C++ の `b ? 'a' : 'b'`（char のまま）、C の `pow(1, 無限大)`、`~変数`、`#define TRUE`・`FALSE`、`const char *const *n`、`D(D(1))`、`vector<std::string> v{…}`・入れ子・テンプレートの中、`p<std::string>(s)`、参照の引数の既定値、テンプレートの `operator<<`、public と private の同じ名前の関数、`string += 数`
  - XR-085 のうち済んだもの。動くようにした：ブロックの中の `using namespace std;`（ブロックの終わりまで）、名前のない引数（定義・参照のプロトタイプ・既定値つき）、プロトタイプに書いた既定値が定義に効くこと（ついでに見つけた）、`enum Color` の後の `Color c`、`T(2.0)`・typedef の名前での型変換、`"\u0041"`、`std::` のない `distance(v.begin(), v.end())`（引数が std の型のときだけ。g++ と同じ）。「まだ」と知らせるようにした：`throw new std::runtime_error(…)`、クラスの中の `typedef enum`、`auto v = {1, 2, 3}`、ASCII でない名前（`int π`）
  - XR-085 の残りも手元では済んだ：数学関数（asin・acos・atan・sinh・cosh・tanh・log2・cbrt・trunc・hypot・fmin・fmax）を足した、内側の波かっこの省略（`R r[] = { 1, "M", 2, "D" }`・`int m[2][2] = {1, 2, 3, 4}`）を動くようにした、C の関数の中の関数・`#if`／`#ifdef` のせいの構文エラー・`strcasecmp`・`__builtin_…` は「まだ」と知らせる。**次は、今あるテストを全部流して壊れた所を直す**
  - 2 度目のクラッシュの後（ほかのセッションの重い確認と重なってメモリが足りなかった疑い。重い確認は 1 つずつ流す）：全テストを流して落ちた 3 件のうち 2 件を直した（わざと壊す確認（mutation）の壊す場所 6 つを今のソースに合わせた＝scripts/mutation-check.mjs、標準ライブラリの数え上げ＝tests/library-limits.json と docs/library.md・library.en.md の 67・229）。画面のテスト（ui-memory）はブラウザが閉じて落ちた（単独で流し直して確かめる）
  - 足したテストの題材：tests/cases/40〜42、tests/cpp-cases/75〜78（出力は本物と同じ）、tests/unsupported/ に 9 本（nested_function.c・if_in_initializer.c・ifdef_unused_branch.c・builtin_popcount.c・strcasecmp.c・non_ascii_identifier.c・new_std_exception.cpp・class_typedef_enum.cpp・auto_brace_list.cpp）。C の `"\u0041"` は gcc と同じ誤りにした（C++ は動く）
  - 済んだ（コミットはまだ）：題材 7 本は出力も gdb との状態の比較も本物と同じ（道具 tests/tools/trace_states.py で、テンプレートの演算子の名前をそろえた）。ADR-054（docs/adr/ADR-054-unseen-mismatches-2.md）と例のテスト 1〜9（直す前のエンジンで 9 つとも落ちることを確かめた）。誤りの題材 4 本（tests/compile-errors/ucn_basic_char.c、tests/cpp-compile-errors/ の local_using_out_of_scope・adl_needs_std_argument・private_overload_call）。わざと壊す確認（mutation）の壊し方 28 通り（ADR-054：…）。写しの文書（README 日英・マニュアル C/C++ 日英・開発計画・反映済みの印 ADR-054）
  - coverage:check は通った（理由のない行 0。途中で直したもの：`enum E : int` は今までどおり「まだ」、structure.js が関数の中の関数を誤りとしない、カバレッジの登録 1 行を今の文面に）
  - test:dom も通った（67 本・4757 件すべて同じ）
  - わざと壊す確認（mutation）の 1 回目：232 通りのうち 231 通りを検出。見逃した 1 通り（XR-070 の「型 名前{a, b, c} の中身を伏せて読み直さない」）は、足した読み直しが既存の題材 68 を先に救うため（コードは要る：単独の `vector<int> v{1, 2, 3};` は壊すと止まる）。題材 tests/cpp-cases/79_brace_init_int_only.cpp を足した（出力・gdb の状態は本物と同じ）。流し直して、見逃した 1 通りも検出した（232 通りすべて）。**いまは coverage:check と test:alone がバックグラウンドで走っている**（題材 79 を足したため。結果が分からなければ流し直す）
  - コミットしていない変更（すべて作業ツリーにある）：src/engine/（builtins・check・lexer・parse・structure）、scripts/mutation-check.mjs、tests/（adr-examples.test.js、cases/40〜42、cpp-cases/75〜79、unsupported/ の 9 本、compile-errors/ucn_basic_char.c、cpp-compile-errors/ の 3 本、tools/trace_states.py、library-limits.json、coverage-allowlist.json）、docs/（adr/ADR-054、development-plan、library.md・library.en.md、handoff）、README 日英、manual/ の 4 つ、CLAUDE.md（反映済みの印）。push・公開はしていない
  - **まだ**：coverage:check と test:alone の結果を見る → コミット（「test:dom」は表示の違いなし）。push・公開・単体の版上げ（0.1.24）は田中さんの許可を取ってから。台帳（XR-083 を done、XR-085 に C・C++ の済んだ分を書く。台帳のコミットは自分のファイルだけを名指し）、依頼元（Visualizers-papers）への知らせ。エンジンの写し ~/.cache/cppvisualizer/xr083-src-backup/ と例の写し xr083-examples/ は、コミットしたら消してよい
  - 手元の例は /tmp/claude-1000/s/089001478541/scratchpad/x/ と、その写しの ~/.cache/cppvisualizer/xr083-examples/（リポジトリの外。テストに足したら消してよい）

### 次のセッションの最初にやること

1. 上の「作業中」の続き（XR-083・XR-085 の C・C++ の分）。そのほかに頼まれた作業は残っていない。この引継ぎの書き直しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）
2. 田中さんに確かめること：ADR-052 の ★1〜★4（案 a）でよいか、サンプルに iomanip・sstream の例を足すか

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
