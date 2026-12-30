# ADR-054：本物では動くのに、違う答えになる・止まる書き方を直す（2 回目）と、未対応の知らせ方の残り

- 状態：決定（2026-12-30。台帳 XR-083 と、XR-085 の C・C++ の分。XR-070・XR-074（ADR-051〜053）の続き）
- 背景：開発に使っていない題材の評価を 0.1.23 で測り直すと、(1) エラーを出さずに本物と違う答えになる書き方が 2 つ、(2) 本物では動くのに止まる書き方、(3) まだ扱えないのに書き間違いのように知らせる書き方が残っていた。(1) は、学習者が気づけないので先に直す

## 直す前の例（どれも本物の gcc・g++ では動く）

| 書き方 | 直す前 |
|---|---|
| C++：`std::cout << (b ? 'a' : 'b')` | `a` でなく `97` と表示する（エラーなし） |
| C：`pow(1.0, 1.0 / c)`（`c` は 0） | `1.000000` でなく `-nan`（エラーなし） |
| C：`int r = ~a;` | `expected expression before '~' token` |
| C++：関数の中の `using namespace std;` | `expected ';' before 'namespace'` |
| C：`#ifdef _MSC_VER` の中の `typedef` | `expected ';' before …`（書き間違いのように見える） |

## 決めたこと

範囲は、田中さんの指示（2026-12-12。授業だけでなく開発でよく・ときどき使う書き方も扱う）に沿って、直す手間の小さいものは動くようにし、そうでないものは「まだ対応していません」と知らせる。

**答えを本物に合わせる**

- C++ の `条件 ? x : y` は、両側が同じ数の型ならその型のまま（`char` どうしは `char`。`cout` は文字で出す）。C は今までどおり `int` に上げる
- `pow` は、底が 1 なら指数が何でも 1、底が -1 で指数が ±無限大なら 1（C の決まり）

**動くようにする（C）**

- `~変数`、`#define TRUE 1`・`#define FALSE 0`（マクロ・列挙の名前としての `TRUE`・`FALSE`）、`const char *const *n`、マクロの引数の中の同じマクロ（`D(D(1))`）
- 内側の波かっこを省いた初期化（`struct R r[] = { 1, "M", 2, "D" };`・`int m[2][2] = {1, 2, 3, 4};`。C++ も）。構造体の要素は、値が定数（数・文字・文字列・列挙の定数）のときだけまとめる
- `<math.h>` の `asin`・`acos`・`atan`・`sinh`・`cosh`・`tanh`・`log2`・`cbrt`・`trunc`・`hypot`・`fmin`・`fmax`（C++ の `<cmath>`・`<math.h>` も）
- 文字列の中の `\u00e9`・`\U0001F600`（UTF-8 のバイト列にする。C では gcc と同じく、`\u0041` のような基本の文字は誤り）

**動くようにする（C++）**

- `std::vector<std::string> v {"a", "b", "c"};`・入れ子の `vector` の `{ }`・テンプレートの中の `std::vector<T> v{a, a, a};`、型引数の `std::string`（`p<std::string>(s)`）
- 参照の引数の既定値（`std::ostream& o = std::cout`・`const std::string& d = D`）、プロトタイプに書いた既定値（定義には書かない形）
- テンプレートの演算子（`template <typename T> std::ostream &operator<<(std::ostream &, const std::vector<T> &)`）
- `public:` と `private:` に同じ名前の関数があるとき、アクセスの指定は宣言ごと
- `string += 数`（`k += c + 'A' - 'a'`。数は `char` に変換される）
- ブロックの中の `using namespace std;`（そのブロックの終わりまで効く。外では今までどおり `'cout' was not declared in this scope`）
- 名前のない引数（定義 `int f(int, int b)`・プロトタイプ `int g(std::vector<int>&, int);`・既定値つき `void put(std::string, int = 3);`）
- `enum Color { RED, WHITE };` の後の `Color c`（値は C と同じく `int` で見せる）
- 型パラメータ・`typedef` の名前での型変換（`T(2.0)`・`Real(n)`。数の型だけ）
- `std::` を書かない `distance(v.begin(), v.end())`・`sort`・`swap`（引数が std の型のときだけ。g++ と同じ。`int` だけの `max(a, b)` は今までどおり誤り）

**「まだ対応していません」と知らせる（書き間違いのように言わない）**

- C：関数の中の関数（gcc だけの書き方）、条件つきの前処理（`#if`・`#ifdef`・`#ifndef`）のために起きた構文エラー（その指令を知らせる）、`strcasecmp` など `<string.h>` の POSIX の関数、`__builtin_…`
- C++：`throw new std::runtime_error("…")`、クラスの中の `typedef enum`、`auto v = {1, 2, 3};`
- C・C++：ASCII でない名前（`int π`）

## 利用者に見える例（tests/adr-examples.test.js の ADR-054 例 1〜9。直す前のコードで 9 つとも落ちることを確かめた）

1. C++ で `std::cout << (b ? 'a' : 'b')` は `a` と表示される。`(i % 2 == 0) ? '\n' : ' '` で区切ると、改行と空白になる（数字にならない）
2. C で `pow(1.0, 1.0 / c)`・`pow(-1.0, 1.0 / c)`（`c` は 0）は `1.000000` と表示される
3. C で `int r = ~a;`、`#define TRUE 1` を使う `if (TRUE)`、引数 `const char *const *n`、`D(D(1))` は動く
4. C++ で `std::vector<std::string> v {"a", "b", "c"};`、`std::vector<std::vector<double>> c{ {1.0, 2.0, 3.0}, {4.0} };`、`p<std::string>(s)` は動く
5. C++ で `void put(int x, std::ostream& o = std::cout)` の `put(1)`、テンプレートの `operator<<` を使う `std::cout << v`、`public` の `s(int)` と `private` の `s(int, int)` があるときの `n.s(1)`、`k += c + 'A' - 'a'` は動く。`n.s(1, 2)` は今までどおり「private なので、クラスの外からは呼べません」
6. C++ で、`main` の中に `using namespace std;` と書くと、その後の `string`・`cout` が使える。別の関数の中に書いた `using namespace std;` は、`main` には効かない
7. C++ で `int pick(int, int b)`、`int twice(int x, int k = 2);` の `twice(4)`、`Color c = WHITE;`、`x / T(2)`、`distance(v.begin(), v.end())` は動く。`max(a, b)`（`a`・`b` は `int`）は今までどおり誤り
8. `struct R r[] = { 1, "M", 2, "D" };` は要素 2 つの配列になり、`asin(1.0)` は `1.5708`
9. 関数の中の関数・`#ifdef` のせいの構文エラー・`strcasecmp`・`__builtin_popcountll`・`throw new std::runtime_error("U")`・`auto v = {1, 2, 3};`・`int π` は、「… はまだ対応していません」と知らせる（英語は `… is not supported yet`）

## 確かめ方

- 動くようにしたもの：題材 `tests/cases/40_bitnot_true_false_macros.c`・`41_pow_special_math.c`・`42_brace_elision.c`、`tests/cpp-cases/75_conditional_char_string_append.cpp`〜`78_local_using_unnamed_params_enum.cpp`（出力は gcc・g++、変数の変化は gdb と比べる）
- 「まだ」と知らせるもの：`tests/unsupported/` の 9 本（gcc・g++ が警告なしで通すことも確かめる）
- 題材は台帳の自作の例から作った（評価の題材のソースは写していない）

## 分かったこと・まだ扱わないもの

- 数学関数は、範囲の外の引数（`asin(2.0)`）で本物が `nan`、このツールが `-nan` と書く（前からの違い。ADR-002 の追記）
- `enum` の名前の型は `int` として扱うので、`Color c = 1;`（本物は誤り）を止めない
- ブロックの中の `using namespace std;` で使えるようになったスレッドの型の名前は、ブロックの外でも型の名前のまま
- 条件つきの前処理（`#if`・`#ifdef`）そのものは、まだ扱わない（知らせ方だけを直した）
- gdb と比べる道具は、テンプレートの関数の中の `vector` を、値を返す関数の終わりで壊した後の値として読むことがある（題材は値を返さない形にした）。テンプレートの演算子の名前（gdb は `operator<< <int>`）は道具の側でそろえた
