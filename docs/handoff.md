# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-29。台帳 XR-070（本物では動くのに止めていた 8 種類）と XR-075 の C・C++ の分（assert・iomanip・sstream）を作った。コミット前。その前（2026-12-27 まで。ADR-050・0.1.20・HAR-043）は handoff-history.md の先頭）

### 今の状態

- **依頼**（田中さん、2026-12-29）：台帳 XR-070 と、XR-075 の CppVisualizer の分。順番は ①`vector<int> v{1, 2, 3};`・`typedef int bool;` ②XR-070 の残り 6 つ ③assert ④`<iomanip>`・`<sstream>`（先に ADR）。XR-074 の C・C++ の分は今回は扱わない。評価の題材（Rosetta Code）は写さない・`../Visualizers-papers/evaluation/unseen` は見ない
- **XR-070（8 つとも直した）**：C は `typedef int bool;`（`<stdbool.h>` なしの bool・true・false はふつうの名前。なしで `bool b;` は gcc と同じ `unknown type name 'bool'`）、`printf("%.*s", 2, p)`（精度までしか読まない。strncpy・strncmp も）、型と同じ名前の変数 `node node = &s;`、添字の引数 18 個以上の printf。C++ は `vector<int> v{1, 2, 3};`、`unsigned(3)`・`long(x)`、まだ値のない配列への `for (auto &c : a) c = 1;`、自分で書いた `operator<<(ostream &, const vector<int> &)`。ついでに `i < int(v.size())` も直した。止め続けること（精度が配列より長い `%.*s`・範囲 for の参照の読み）は tests/ub.test.js に 8 件
- **assert（ADR-051）**：`<assert.h>`・`<cassert>`。成り立たないとその行で止まり、条件を見せる（単体の error.type は `AssertionFailed`）。`#define NDEBUG` が前にあれば条件を評価しない。tests/assert.test.js（本物の stderr・SIGABRT と比べる 13 件）
- **`<iomanip>`・`<sstream>`（ADR-052。★1〜★4 は勧める案 a で作った。田中さんの確認はまだ）**：操作子（setw は 1 回、ほかは続く）、stringstream・ostringstream・istringstream（局所・大域の変数と参照の引数）、区切りの文字の getline、eof・fail・good・clear、`cin >> bool`、`!cin`。ビューは画面を変えず `"12▸ 34 56"`・`(eof, fail)`。値で返す関数・フィールド・vector の要素・`ios::` の印・`ws`・`quoted`・`ignore` などは「まだ対応していません」
- **テスト**：題材 C 35〜38・C++ 68〜72（gcc・g++ と出力、gdb と変数の変化）、tests/iomanip.test.js（乱数 750 行を g++ と行ごとに）、compile-errors（C 7 本・C++ 25 本）、unsupported 10 本、ADR-051 例 1〜3・ADR-052 例 1〜5（直す前は落ちることを確かめた）、わざと壊す確認（mutation）に 28 通り。既存の 168 本のトレースは前と同じ（compare-traces）
- **文書**：ADR-051・052、library.md 日英（error.type・値の JSON・Known Limitations・数え上げ 13/16・「次の版」の行）、README 日英、C・C++ のマニュアル日英、開発計画、反映済みの印 ADR-052。古い「0. 最新」は handoff-history.md の先頭へ移した
- **コミットしていない**（下の「次にやること」1）。push・公開・単体の版上げ（0.1.21）は田中さんに確認してから
- **確認の途中**：2 回目は test:dom（67 本・4757 件の表示がすべて前と同じ）と、わざと壊す確認（mutation）が通り、coverage:check はテストの通っていない行が 1 行（check.js の、getline に移して届かなくなった const の文字列の誤り）。その行を消し、getlineCall の文面を g++ に合わせ（`getline(std::istringstream&, const std::string&)`）、題材 tests/cpp-compile-errors/getline_const_sstream.cpp を足した。3 つと test:alone を流し直している（3 回目）。1 回目に落ちた std-typedefs の表（iomanip・sstream）は直してある

### 次のセッションの最初にやること

1. `git status -sb`。3 つの確認と `npm run test:alone` が通っていなければ流し直し、名指しで `git add` してコミット（表示が変われば、メッセージに「test:dom」と意図した違い）
2. 台帳：XR-070 を done（コミットと版）、XR-075 の CppVisualizer の行にチェック（Go・Java・Python は済みなので done になる）。`../agentic-coding-notes` は自分が変えたファイルだけ名指しで add・コミット（push しない）
3. 田中さんに確かめること：push と公開、単体 0.1.21 を出すか、ADR-052 の ★1〜★4（案 a）でよいか、サンプル（samples/cpp/）に iomanip・sstream の例を足すか

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
