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
- **単体 0.1.21**（田中さん「単体 0.1.21 も出してください」）：版の文字を 0.1.21 に書き換えてコミットした。compare-lib-release は 354 件のうち 18 件だけが違う（新しい題材 9 本の日英）。確認は通った（coverage:check は同時に流した回に interpreter.js:575 の 1 行が「通っていない」と出たが、単独で流すと出ない。原因は確かめていない。test:dom は 67 本・4757 件すべて同じ）。残り：push → `node scripts/build-lib.mjs --release` → Release `cpp-interpreter-v0.1.21` → 公開の実行をもう 1 回（Pages の lib/ に 0.1.21 を置く）
- **JS のエンジンのタグ上げの依頼**（jsinterpreter-lezer のセッションから。台帳 XR-073・XR-037）：ci.yml の INTERP_LEZER_REF と CLAUDE.md の一覧を multilang-lezer-2026.12.27 → 2026.12.29 に。まだ手を付けていない（0.1.21 のあと。確認・コミット・台帳 XR-037 の 1 行まで進めてよい。push は依頼元。済んだらコミットの番号と確かめたことを返す）
- この引継ぎの書き直しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）

### 次のセッションの最初にやること

1. `git status -sb`。`gh run view 52538287527` で公開の実行の結果を見る（成功なら C 版・C++ 版の公開のページで `#include <sstream>` の例が動くことを確かめる。落ちていたら直す）。台帳 `../agentic-coding-notes` の `31c1829` は push していない
2. 田中さんに確かめること：push と公開（C 版・C++ 版）、単体 0.1.21 を出すか、ADR-052 の ★1〜★4（案 a）でよいか、サンプル（samples/cpp/）に iomanip・sstream の例を足すか（足すならマニュアルの画像も撮り直す）
3. push するなら `git log --oneline @{u}..HEAD` を見て、`git push origin <コミット>:main`。CI の結果を見る

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
