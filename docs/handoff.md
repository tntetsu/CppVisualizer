# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-29。台帳 XR-070（本物では動くのに止めていた 8 種類）と XR-075 の C・C++ の分（assert・iomanip・sstream）を作ってコミットした（add9b6f）。push 済み・公開の実行中。その前（2026-12-27 まで。ADR-050・0.1.20・HAR-043）は handoff-history.md の先頭）

### 今の状態

- **依頼**（田中さん、2026-12-29）：台帳 XR-070 と、XR-075 の CppVisualizer の分。順番は ①`vector<int> v{1, 2, 3};`・`typedef int bool;` ②XR-070 の残り 6 つ ③assert ④`<iomanip>`・`<sstream>`（先に ADR）。XR-074 の C・C++ の分は今回は扱わない。評価の題材（Rosetta Code）は写さない・`../Visualizers-papers/evaluation/unseen` は見ない
- **XR-070（8 つとも直した）**：C は `typedef int bool;`（`<stdbool.h>` なしの bool・true・false はふつうの名前。なしで `bool b;` は gcc と同じ `unknown type name 'bool'`）、`printf("%.*s", 2, p)`（精度までしか読まない。strncpy・strncmp も）、型と同じ名前の変数 `node node = &s;`、添字の引数 18 個以上の printf。C++ は `vector<int> v{1, 2, 3};`、`unsigned(3)`・`long(x)`、まだ値のない配列への `for (auto &c : a) c = 1;`、自分で書いた `operator<<(ostream &, const vector<int> &)`。ついでに `i < int(v.size())` も直した。止め続けること（精度が配列より長い `%.*s`・範囲 for の参照の読み）は tests/ub.test.js に 8 件
- **assert（ADR-051）**：`<assert.h>`・`<cassert>`。成り立たないとその行で止まり、条件を見せる（単体の error.type は `AssertionFailed`）。`#define NDEBUG` が前にあれば条件を評価しない。tests/assert.test.js（本物の stderr・SIGABRT と比べる 13 件）
- **`<iomanip>`・`<sstream>`（ADR-052。★1〜★4 は勧める案 a で作った。田中さんの確認はまだ）**：操作子（setw は 1 回、ほかは続く）、stringstream・ostringstream・istringstream（局所・大域の変数と参照の引数）、区切りの文字の getline、eof・fail・good・clear、`cin >> bool`、`!cin`。ビューは画面を変えず `"12▸ 34 56"`・`(eof, fail)`。値で返す関数・フィールド・vector の要素・`ios::` の印・`ws`・`quoted`・`ignore` などは「まだ対応していません」
- **テスト**：題材 C 35〜38・C++ 68〜72（gcc・g++ と出力、gdb と変数の変化）、tests/iomanip.test.js（乱数 750 行を g++ と行ごとに）、compile-errors（C 7 本・C++ 25 本）、unsupported 10 本、ADR-051 例 1〜3・ADR-052 例 1〜5（直す前は落ちることを確かめた）、わざと壊す確認（mutation）に 28 通り。既存の 168 本のトレースは前と同じ（compare-traces）
- **文書**：ADR-051・052、library.md 日英（error.type・値の JSON・Known Limitations・数え上げ 13/16・「次の版」の行）、README 日英、C・C++ のマニュアル日英、開発計画、反映済みの印 ADR-052。古い「0. 最新」は handoff-history.md の先頭へ移した
- **コミットした（`add9b6f`）。push した**（2026-12-29、田中さん「コミット・プッシュ・公開をお願いします」）。CI（run 52538276047）と公開の実行（run 52538287527）は成功。C 版・C++ 版の公開ページの app.bundle.js に新しいエンジン（ostringstream・assertOff）が入っていることを確かめた。確認は 3 回目ですべて通った：coverage:check（行 99.7%。理由のない行なし）、test:dom（67 本・4757 件の表示がすべて前と同じ）、わざと壊す確認（mutation。変わった通りをすべて見つけた）、test:alone。途中で直したもの：std-typedefs の表（iomanip・sstream で使える size_t など）、getline の先が const の文字列のときの文面（g++ と同じ `std::istringstream&`）
- **台帳**：XR-070 を done、XR-075 は CppVisualizer にチェック（4 つとも付いたので done）。`../agentic-coding-notes` の `31c1829`（push していない）
- **単体 0.1.21**（田中さん「単体 0.1.21 も出してください」）：版の文字を 0.1.21 に書き換えてコミットした。compare-lib-release は 354 件のうち 18 件だけが違う（新しい題材 9 本の日英）。確認は通った（coverage:check は同時に流した回に interpreter.js:575 の 1 行が「通っていない」と出たが、単独で流すと出ない。原因は確かめていない。test:dom は 67 本・4757 件すべて同じ）。コミット `6f1d45f` を push し、Release `cpp-interpreter-v0.1.21`（4 つのファイル）を作った。公開の実行をもう 1 回流している（run 52541102825。成功。https://tntetsu.github.io/CppVisualizer/lib/cpp-interpreter-0.1.21.js が取れる）。**push の CI（run 52540954517）は落ちた**：coverage:check で interpreter.js:575（thread・async に関数へのポインタを渡す行。今回の変更の行ではない）が「通っていない」と出た。同じコミットの公開の実行では通り、手元でも同時に流した 1 回だけ出た。届くテストが実行によって通ったり通らなかったりする。**原因が分かって直した（コミット前。HAR-044）**：印を入れて全テストを流すと、どのテストもその行に届いていなかった（ふだんの「通っている」のほうがぶれ。印は元に戻した）。届く例 `void (*fp)(int) = addTo; thread t(fp, 5);`・`thread u(&addTo, 7);`・`async(gp, 21)` はエンジンの誤りで落ちていた（ADR-048 の段階 1 から）。interpreter.js の prepareTask を直し（関数へのポインタから定義を引く）、題材 tests/cpp-cases/73_thread_function_pointer.cpp（g++・gdb と同じ）、わざと壊す確認（mutation）1 通り、docs/harness/HAR-044・README の表、library.md 日英の「次の版」の行を足した。3 つの確認と test:alone は通った（test:dom は 67 本・4757 件同じ）。コミットした（下の「次にやること」の番号）。push は田中さんに確かめてから（0.1.21 にはこの誤りが残っている。次の版で直る）
- **JS のエンジンのタグ上げ（jsinterpreter-lezer のセッションの依頼。台帳 XR-073・XR-037）＝ コミット済み（`a6074c1`）・push していない**：ci.yml の INTERP_LEZER_REF と CLAUDE.md を multilang-lezer-2026.12.29 に。新旧のタグのエンジンを取り出して、依頼に書かれた振る舞いの変化（`{ }` のアロー関数の次の行の `[`、同じ行の `(`・`[` の構文エラー、`&&` の文面、続けて読む形は前と同じ）を確かめた。画面の bundle（../JSVisualizer-multilang/web/interpreter.bundle.js。git に入っていない）を新しいタグで作り直した。台帳 XR-037 に 1 行（agentic-coding-notes の `baf2bb5`。push していない）。依頼元に SendMessage で返事をした（コミットの番号・確かめたこと・上に 172cd30 が乗っていること）。push は依頼元が田中さんの許可を取って行う
- この引継ぎの書き直しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）

### 次のセッションの最初にやること

1. `git status -sb`。**`172cd30` を push した**（2026-12-30、田中さん「172cd30 を push して、単体 0.1.22 も出してください」。タグ上げの `a6074c1` も一緒に出た。依頼元への知らせはまだ）。push の CI（run 52547697808）は成功
2. **単体 0.1.22 を出す途中**：版の文字を 0.1.22 に書き換えた（version.js・c/cpp-interpreter.js・lib/example.html・README 日英・library.md 日英。コミット前）。compare-lib-release と 3 つの確認・test:alone を流している。残り：コミット → push → `node scripts/build-lib.mjs --release` → Release `cpp-interpreter-v0.1.22`（題は「c-interpreter / cpp-interpreter 0.1.22」。4 つのファイル）→ `gh workflow run ci.yml --ref main`（Pages の lib/ に置く。走っている間は push しない）→ lib/cpp-interpreter-0.1.22.js が取れることを確かめる
3. 依頼元（jsinterpreter-lezer のセッション）に、a6074c1 が 172cd30 と一緒に push されたことと CI の結果を知らせる
4. **台帳 XR-074 の C・C++ の分（0.1.22 のあとで始める）**：Visualizers-papers のセッションから、田中さんに頼まれたとして依頼が来た（2026-12-30。前の依頼の「今回は扱いません」は XR-070 の回の話）。内容は、未対応を書き間違いのように知らせない。手本は PyVisualizer ADR-051・JavaVisualizer ADR-034（`src/engine/known-names.js` の名前の表、文面「… は C++ にはありますが、…」、英語 `… exists in C++, but it is not supported yet`）。約束：Rosetta Code は写さない、`evaluation/unseen` は見ない、push・公開は田中さんに確認、ADR-004 の文面は変えない。終わったら台帳 XR-074 を済み・done に（自分のファイルだけ add）。今の版で確かめた例（scratchpad の k/）：まだ書き間違いのように言うもの＝文・宣言・型のマクロ、`time_t`・`clock_t`、`_Generic`、`using I = int;`、`constexpr`、`enum class`、`string_view`、`if (auto n = …; …)`、`0b101`。逆に `vectr<int>`（つづりの誤り）を「まだ対応していません」と言う
5. 田中さんに確かめること（残り）：台帳（`31c1829`・`baf2bb5`）の push、ADR-052 の ★1〜★4（案 a）でよいか、サンプルに iomanip・sstream の例を足すか

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
