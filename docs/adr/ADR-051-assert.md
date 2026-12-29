# ADR-051：assert（C の `<assert.h>`、C++ の `<cassert>`）

- 状態：決定（2026-12-29。台帳 XR-075 で田中さんが「対応する」と決めた。細かい範囲はこの ADR で決めた）
- 背景：開発に使っていない題材 300 課題の評価（台帳 XR-075）で、`<cassert>` が 7 本、`<assert.h>` が 5 本、「まだ対応していません」で止まった。`assert` は、授業では事前条件の確かめに、開発では広く使う（範囲の判断の基準「授業か開発でよく・ときどき使うもの」に当たる）

## 本物（gcc 13.3・g++ 13.3、glibc 2.39）で確かめたこと

| プログラム | 本物 |
|---|---|
| `assert(n % 2 == 0);` が成り立つ | 何も起きない |
| 成り立たない | 標準エラー出力に `a.out: main.c:4: half: Assertion ` `` `n % 2 == 0' `` ` failed.` と出して、SIGABRT で異常終了する（終了コード 134）。C++ では関数の所が `int main()` の形 |
| 条件の文字 | 書いたとおりの式を、空白を 1 つに詰めて出す。マクロは展開する前の名前のまま（`n <= LIMIT`） |
| `assert(p)`（ポインタ）・`assert(d)`（`double`）・`assert(n > 0 && "説明")` | 通る（条件は `if` と同じ） |
| `#define NDEBUG` のあとで `#include <assert.h>` | `assert` は何もしない。条件も評価しない（`assert(n++ > 5);` で `n` は増えない） |
| `assert(a, 2);` | エラー `macro "assert" passed 2 arguments, but takes just 1` |
| `assert();` | C は `expected expression before ')' token`、C++ は `expected primary-expression before ')' token` |
| `assert(構造体)` | C は `used struct type value where scalar is required`、C++ は `invalid 'static_cast' from type 'P' to type 'bool'` |
| `int y = assert(x);` | エラー `void value not ignored as it ought to be` |
| `#include` を忘れる | C は警告 `implicit declaration of function 'assert'` のあとリンクで失敗、C++ はエラー `'assert' was not declared in this scope` |
| 成り立たない `assert` の前の `printf` | 出力先がパイプだと、ためていた出力を流さずに終わる（画面に出るかは出力先で変わる） |

## 決めたこと

1. **扱うもの**：`assert(条件)`。ヘッダーは C の `<assert.h>`、C++ の `<cassert>` と `<assert.h>`。条件は `if` と同じ（数・ポインタ。C++ は `bool`・クラスの `operator bool`・スマートポインタも）。式の値は `void`
2. **成り立たないとき**：その行で止め、実行時エラーとして説明する。未定義動作ではないので、種類は新しく `assert` とする（インタープリター単体の `error.type` は `AssertionFailed`）
   - 日本語：`assert の条件 n % 2 == 0 が成り立ちませんでした（関数 half。本物のプログラムは、ここでメッセージを出して異常終了します）`
   - 英語：本物の文面の `Assertion ` `` `n % 2 == 0' `` ` failed.`（プログラムの名前・ファイルの名前・関数の名前は付けない。行は別に出る。CLI は `main.c:4: Assertion …` の形）
   - 止まる前の出力は残す（本物は出力先によっては失うが、学習者には「どこまで動いたか」が見えるほうがよい）
3. **`NDEBUG`**：`<assert.h>` を読み込む行より前に `#define NDEBUG` があれば、`assert` は何もしない。条件は検査もしないし、評価もしない（本物の前処理と同じ）
4. **ステップ実行・画面**：`assert` の行は、ほかの関数の呼び出しの文と同じに止まる。画面（JSVisualizer の作業ブランチ）は変えない
5. **誤り**：上の表のとおり、本物と同じ文面で止める。C の `#include` 忘れは、ほかの標準の関数と同じく gcc の警告の文面で止める
6. **扱わないもの**：`static_assert`（今までどおり「まだ対応していません」）。`#undef NDEBUG` で読み込み直すこと（`#undef` そのものがまだ）。`abort()`（今までどおり「まだ」）

## 利用者に見える例（tests/adr-examples.test.js の ADR-051 例 1〜3。直す前のコードで 3 つとも落ちることを確かめた）

1. 成り立つ `assert` は何もしない：`assert(n > 0);` のあとの `printf` がそのまま動く
2. 成り立たない `assert` は、その行で止まる：`int half(int n) { assert(n % 2 == 0); … }` を `half(3)` で呼ぶと、`assert` の行で「assert の条件 n % 2 == 0 が成り立ちませんでした」と表示され、それまでの出力は残る
3. `#define NDEBUG` を `#include <assert.h>` の前に書くと、成り立たない `assert` でも止まらない

## 確かめ方

- 成り立つ場合・`NDEBUG`：題材 `tests/cases/37_assert.c`・`38_assert_ndebug.c`・`tests/cpp-cases/70_cassert.cpp` を、本物と出力（`tests/oracle.test.js`）・変数の変化（`tests/line-state.test.js`）で比べる
- 成り立たない場合：`tests/assert.test.js` が、本物の標準エラー出力の行・条件の文字・SIGABRT と比べる（C 6 件・C++ 4 件）
- 誤り：`tests/compile-errors/assert_*.c`・`tests/cpp-compile-errors/assert_*.cpp`（8 本）

## 影響

- `src/engine/parse.js`（ヘッダーと `NDEBUG`）、`check.js`（`assertCall`）、`interpreter.js`（実行）、`src/lib/interpreter.js`（`AssertionFailed`）、`scripts/run.mjs`（CLI の表示）
- 文書：`docs/library.md`・`library.en.md`（値・種類・数え上げ）、README、マニュアル、`tests/library-limits.json`（`assert.h`・`cassert` を「使える」に）
- 台帳 XR-075 の CppVisualizer の行
