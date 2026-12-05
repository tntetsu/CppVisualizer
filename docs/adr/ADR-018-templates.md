# ADR-018: テンプレート — 型引数が何に決まったかを見せる（呼び出しの名前に型引数、変数は実際の型）

- ステータス: 採用（2026-12-05、田中さん「台帳 XR-025 を進めてください」。範囲は田中さんが 3 案から選んだ）
- 日付: 2026-12-05
- 台帳: XR-025（GoVisualizer の ADR-007 の決定 7 から回ってきた項目）

## 背景

C++ のテンプレートは、`template <…>` と書いた所で「テンプレートの定義はまだ対応していません」と止めていた（ADR-009 の追記 5d）。
GoVisualizer がジェネリクスの見せ方を決めた（Go の ADR-007、案 A：呼び出しの名前に型引数、変数は実際の型）。同じ考え方を C++ の書き方で動かす。

初学者がつまずくのは、**同じ関数が呼び出しごとに違う型で動く**こと、**型引数を書かなくても引数から決まる**（推論）こと、**型が合わないとコンパイルエラーになる**こと。画面で見せたいのは「この呼び出しでは `T` が何に決まったか」。

分かっていたこと：

- `@lezer/cpp` はテンプレートの定義（`TemplateDeclaration`）・型の引数（`TemplateType`）を誤りなく読む。式は自前の解析器（`ExprParser`）が読み直すので、`maxOf<double>(…)`・`Stack<int>()` はそこで読む
- 画面は変えずに見せられる：呼び出しの名前はフレームの名前（`frame.name`）、変数の型はエンジンがフレームに持たせる表（`frame.varTypes`）を言語プロファイルが引く。どちらもエンジンが作る
- 本物：gdb の関数の名前は `maxOf<int>`・`Stack<int>::push`（`std::string` は `std::__cxx11::basic_string<char, …>`）。g++ のエラーは `no matching function for call to 'maxOf(int, double)'`（型引数を書いたら `twice<int, int>(int)`）、本体の誤りは実体ごとに `In instantiation of …` のあとの最初の `error:`（`no match for 'operator>' (operand types are 'Point' and 'Point')`）、`Box b;`（型引数なし）は C++17 で `class template argument deduction failed:`、数の違いは `wrong number of template arguments (1, should be 2)`

## 比べた案（範囲。★ 田中さんが選んだ）

| | 関数＋クラス（★） | 関数テンプレートだけ | もっと広く |
|---|---|---|---|
| 動かすもの | 関数テンプレート（推論・`maxOf<double>(…)`）、クラステンプレート（メンバー関数はクラスの中で定義） | 関数テンプレートだけ。クラスは次の回 | 左に加えて、クラスの外でのメンバー関数の定義（`template <typename T> void Stack<T>::push(T v)`）と、型でないパラメータ（`template <int N>`） |
| よい所 | 入門書の範囲（`max` と `Stack`）がそろう | 小さく確かめてから広げられる | 書き方の幅が広い |
| 弱い所 | | `Stack<int>` の例が書けない | 作業が大きい |

## 決定

1. **見せ方**（GoVisualizer の ADR-007 の案 A と同じ。台帳 XR-025）：呼び出しの名前に、推論したものも含めて決まった型引数を本物の書き方で付ける（`maxOf<int>`・`firstOf<int, double>`）。変数は実際の型で書く（`int a`。型パラメータの名前 `T` では書かない）。クラステンプレートの実体は `Stack<int>`（変数の型・メモリのビューの箱・メンバー関数のフレーム `Stack<int>::push`）。名前の型は画面の書き方（`string`・`vector<int>`）で、gdb の名前（`maxOf<int>`・`Stack<int>::push`）とそろう
2. ★ **範囲**：関数テンプレートとクラステンプレート。型パラメータは `typename T`・`class T` だけ。次は「まだ対応していません」で止める：型でないパラメータ（`template <int N>`）、既定の型引数、可変個の型パラメータ、特殊化（`template <>`）、クラスの外でのクラステンプレートのメンバー関数の定義、関数テンプレートの多重定義（同じ名前の関数テンプレート・関数を 2 つ以上）、関数テンプレートを呼ばずに値として使うこと
3. **型引数の推論**：引数の型から決める（値で受け取る引数は配列・関数を先頭へのポインタにし、参照を外す）。照らし合わせる形は `T`・`T *`・`T &`・`const T &`・`T[]`・`vector<T>`・`map<K, V>`・`Stack<T>`（クラステンプレートの実体）。`<` `>` に書いた型パラメータは推論しない（引数を変換する。`maxOf<double>(2, 7.5)` の 2 は double に）。決まらない・1 つに決まらないときはコンパイルエラー
4. **動かし方**（エンジンの中）：本物の実体化と同じく、決まった型引数ごとに、型パラメータをその型に結び付けて定義の木を変換し直し、ふつうの関数・クラスとして検査・実行する（`parse.js` の `withTypes`・`instantiateClass`・`functionTemplate`）。型パラメータは typedef の名前と同じに引けるので、宣言・キャスト・式の解析器はそのまま使える。クラステンプレートの実体は型を読んだ所（変換の途中）で作り、関数テンプレートの実体は静的な検査が型引数を決めた所で作って、関数の並びの後ろに足す（本体の検査は実体ごとに行う。本物と同じく、本体の誤りは使った型で見つかる）
5. **エラー**：英語は g++ の最初のエラーの文面と行（`tests/cpp-compile-errors/template_*.cpp`・`class_template_*.cpp` の 7 つで比べる）。日本語は初学者向けの説明（「関数テンプレート maxOf の T が 1 つに決まりません（int と double）。引数の型をそろえるか、maxOf<int>(…) のように < > の中に型を書きます」）
6. **比べ方**：本物の `g++`（出力）と gdb（変数の値の変化の列）で、今と同じく比べる（`tests/cpp-cases/29_templates.cpp`・`samples/cpp/43_templates.cpp`）。gdb の道具（`tests/tools/trace_states.py`）を 2 か所直した：テンプレートの実体ごとに同じ行が別の番地になるので、行の始まりの番地をフレームの関数の中から選ぶ。関数の名前の `std::__cxx11::basic_string<char, …>` を `string` と読む

## 利用者に見える例（tests/adr-examples.test.js の ADR-018 例 1〜4）

```cpp
template <typename T> T maxOf(T a, T b) { … }
template <typename T> class Stack { public: void push(T v) { … } T pop() { … } … };

int x = maxOf(3, 5);              // 例 1：コールスタックは maxOf<int>、変数は int a = 3・int b = 5
double z = maxOf<double>(2, 7.5); // 例 2：maxOf<double>、a は double（2 を変換した）
Stack<int> st;                    // 例 3：main の変数は Stack<int> st、st.push(10) のフレームは Stack<int>::push（this は Stack<int> *、v は int）
maxOf(3, 2.5);                    // 例 4：コンパイルエラー「関数テンプレート maxOf の T が 1 つに決まりません（int と double）…」
                                  //       （英語：no matching function for call to 'maxOf(int, double)'）
```

## 影響

- `parse.js`（テンプレートの定義・実体・式の解析器の `<…>`）、`check.js`（`templateCall`・`deduce`）、`types.js`（`tparam`・`tinst`・`hasTparam`）を直した。画面（JSVisualizer の作業ブランチ）は変えていない（台帳 XR-025 に CppVisualizer の側を書く）
- 比べて見つけたこと（テンプレートと関係なく、前からある違い）：g++ は、値で受け取った引数を `return b;` で返すとき、写さずに中身を移す（`std::string` の `b` は空になる）。エンジンは写すので、そのあとの `b` の値が gdb と違う。移すこと（ムーブ）は ADR-019 で本物どおりにした。サンプルでは `string` の `maxOf` を使わない
- `string("a")`（`string` の関数形式の作り方）と `P p = P{2, 1.5};`（コンストラクタのない構造体）は、テンプレートと関係なく使えなかった。下の追記で直した
- マニュアル（C++ の日本語・英語）・README（日本語・英語）の「使える範囲」「まだ使えないもの」を直した

## 追記（2026-12-05）：テンプレートの作業で見つけた作り方を使えるようにする（田中さん「見つけた制限を直す」）

テンプレートの例を書く中で、テンプレートと関係なく、g++ が通すのにエンジンが止める書き方が見つかった。

- `string("ab")`・`string()`・`std::string(s)`・`string{"cd"}`（一時的な string を作る式）が「string が宣言されていません」になっていた。変数の宣言（`string s("ab");`）は前から使えた
- `string s(3, 'x');`（同じ文字を n 個）が「s の初期化の値は 1 つです」と、正しいプログラムを誤りとしていた
- `Point p = Point{2, 1.5};`（コンストラクタのない構造体を { } で作って初期化する）が「Point にはコンストラクタがありません」になっていた。式の中の `Point{2, 1.5}` は前から使えた（変数の初期化に回したとき、{ } で書いたことが落ちていた）

決定：

1. 一時的な string を作る式を、変数の宣言と同じ意味にする（`string()` は空、`string(x)` は文字列か `char *` から作る）
2. `string(n, c)`（宣言・式・コンストラクタの初期化リストの `: line(w, '-')`）は、同じ文字を n 個並べる。n は数ならよい（g++ と同じく小数は整数に直す）。n が負・大きすぎるときは、本物と同じく `std::length_error` で止まる
3. ほかの作り方（`string("abc", 2)`・`string{'a', 'b'}` など）は「まだ対応していません」で止める
4. `P p = P{…};` は `P p{…};` と同じく、フィールドを順に初期化する（`Counter{…}` の式にも { } で書いたことを残す）

確かめ方：`tests/cpp-cases/30_string_construct.cpp`（g++ の出力・gdb の変数の状態と比べる）、ADR-018 例 5〜7（直す前のコードで 3 つとも失敗することを確かめた）。

利用者に見える例：

```cpp
string s = string("ab");     // 例 5：s は "ab"。string() は ""、string a(3, 'x') は "xxx"
Point p = Point{2, 1.5};     // 例 6：p.x は 2、p.y は 1.5
string t("abc", 2);          // 例 7：「string の作り方のうち、… はまだ対応していません」
```
