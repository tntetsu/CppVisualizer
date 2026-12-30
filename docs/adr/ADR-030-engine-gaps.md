# ADR-030: インタープリター単体 0.1.0 で見つけたエンジンの抜けを直す（誤解を招く文面と、map のキーの書き換え）

- ステータス: 採用（2026-12-12、田中さんが「ほかの抜けも直してから 0.1.1 をまとめて出してください」と決めた）
- 日付: 2026-12-12
- 元: ADR-028 の Known Limitations（標準ライブラリの数え上げ）。台帳 XR-052（C の `...`）。構造化束縛は ADR-029

## 背景

インタープリター単体の 0.1.0（ADR-028）を出す前に、本物の gcc・g++・gdb から標準ライブラリの名前を取り出してエンジンに渡し、扱えないものを数えた。使えないこと自体は「まだ対応していません」と言えばよいが、次のものは**学習者の誤りのように見える文面**を返していた：

| 書き方 | 0.1.0 の文面 | 本物 |
|---|---|---|
| `isblank(32)`・`sinf(1.0f)` など C の標準の関数 171 個 | 「isblank が宣言されていません」 | 使える |
| `find(…)`・`stol(…)` など C++ の標準の関数 22 個 | 「find が宣言されていません」 | 使える |
| `auto it = v.begin();` | 型の誤り（`incompatible types … 'iterator'`） | 使える |
| `std::out_of_range e("bad");` | 型の誤り | 使える |
| `FILE *fp = fopen(…);` | 「FILE が宣言されていません」 | 使える |
| `int s(int n, ...) { … }` | 「引数が多すぎます」（呼んだ所で） | 使える |
| `template <typename... T>` | 「型でないテンプレートの引数」 | 使える |

逆に、`for (auto &p : m)` の `p.first = …`（map のキーの書き換え）は、g++ がエラーにするのに通していた。

## 決定

1. **本物にある標準の関数の名前を、エンジンに持たせる**（`src/engine/std-names.js`）。C は、使えるヘッダー 9 個の関数を `gcc -std=c17 -aux-info` から取り出したもの（290 個。`tests/library-limits.json` と同じことをテストが確かめる）。C++ は `<algorithm>`・`<numeric>`・`<string>`・`<utility>`・`<iterator>` の主な関数。**呼んだとき**だけ「標準ライブラリの関数 ○○ は、まだ対応していません」と言う（呼ばない名前の書き間違い `count + 1` は、これまでどおり「宣言されていません」）
2. 次の書き方は「まだ対応していません」と言う：イテレーターを変数に入れること（`auto it = v.begin();`）、例外のクラスのオブジェクトを変数として作ること、ファイルの読み書き（`FILE`）、可変長引数の関数を書くこと（`...`。`<stdarg.h>` はまだ）、可変個のテンプレートの引数
3. **map のキー（`first`）は const**。`p.first = 2;` は g++ と同じ `assignment of read-only member 'std::pair<const int, int>::first'`、キーが string なら `no match for 'operator=' (operand types are 'const std::__cxx11::basic_string<char>' and 'const char [2]')` で止める
4. 動かす範囲は広げない（`find`・`FILE`・`...` などを動かすのは、それぞれ別に決める。`...` を動かすことは台帳 XR-052 に残す）

## 利用者に見える例（tests/adr-examples.test.js の ADR-030 例 1〜3）

（下の例の文面は、ADR-053 で「isblank は C にはありますが、このツールはまだ対応していません」に変えた）

例 1：`#include <ctype.h>` のあとで `isblank(32)` を呼ぶと「標準ライブラリの関数 isblank は、まだ対応していません」（英語は `the standard library function 'isblank' is not supported yet`）。C++ の `find(v.begin(), v.end(), 2)` も同じ。宣言していない変数 `count` を使ったときは「count が宣言されていません」のまま

例 2：次はどれも「まだ対応していません」と言う（英語）：
- `auto it = v.begin();` → `storing an iterator in a variable is not supported yet`
- `std::out_of_range e("bad");` → `an exception object as a variable is not supported yet`
- `FILE *fp = fopen("a.txt", "r");` → `file input/output (FILE) is not supported yet`
- `int sum(int n, ...) { … }` → `defining a variadic function is not supported yet`
- `template <typename... T>` → `variadic templates are not supported yet`

使える形は変わらない：`sort(v.begin(), v.end())`、`throw out_of_range("bad")` と `catch (out_of_range &e)`

例 3：`for (auto &p : m) { p.first = 2; }`（`map<int, int>`）は、g++ と同じ文面のコンパイルエラー。`p.second = 5;` は動く

本物との比べ：`tests/unsupported/`（gcc は警告なしで通す：`variadic_function.c`・`file_io.c`・`library_isblank.c`）、`tests/cpp-compile-errors/map_key_assign_*.cpp`（g++ と行・文面）。

## 影響

- 変えたもの：`src/engine/std-names.js`（新しく）、`src/engine/check.js`（呼んだ名前の印・イテレーター・例外の変数・`FILE`・map のキー）、`src/engine/parse.js`（`...` の関数の定義。lezer は C の `(int n, ...)` の `...` を木に入れないので、`( )` の中の字も見る・可変個のテンプレート）
- 画面の表示は変わらない（サンプルはどれも使わない）
- インタープリター単体：標準ライブラリの数え上げの「宣言されていません」は 0 になった（C は使える 55・まだ 235、C++ の関数は 9・27）。Known Limitations の「文面がずれている」行を直した。0.1.1 の変更の記録に書く

## 追記（2026-12-12）：C の `...` は ADR-031 で動くようにした

決定 2 の「可変長引数の関数を書くこと」のうち、C は [ADR-031](ADR-031-variadic-functions.md) で動くようにした（`<stdarg.h>`）。例 2 の `int sum(int n, ...) { … }` が「まだ対応していません」になるのは C++ だけになった（テストも C++ で確かめる）。上の「本物との比べ」の `variadic_function.c` は、C で動くので消し、`tests/cases/26_variadic.c`（gcc・gdb と比べる）にした。

## 追記（2026-12-12）：C++ のふつうの関数の `...` は ADR-032 で動くようにした

C++ のふつうの関数の `...` も、[ADR-032](ADR-032-cpp-variadic-functions.md) で動くようにした（`<cstdarg>`）。例 2 の「まだ対応していません」のテストは、メンバー関数の `...`（`a variadic member function is not supported yet`）で確かめる。可変個のテンプレートは、この ADR のまま「まだ」。

## 追記（2026-12-13）：イテレーターと find は ADR-038 で動くようにした

例 1 の `find`、例 2 の `auto it = v.begin();` は、[ADR-038](ADR-038-iterators.md) で動くようにした。例 1 のテストは「まだ」の関数を `find_if` に替え、`std::find_if` と `std::` を付けても「まだ対応していません」と言うこと（ADR-038 の作業で見つけて直した）を足した。`find_if` も [ADR-045](ADR-045-algorithms-with-functions.md) で動くようにしたので、テストの「まだ」の関数は `stable_sort` に替えた。例 2 のテストからは `auto it` を外した。
