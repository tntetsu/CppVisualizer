# ADR-045: 関数を渡すアルゴリズムと <numeric> を、本物と同じ順に関数を呼ぶ形で動かす

- ステータス: 採用（2026-12-14、田中さん「すべて案の通りお願いします」。機能の比較表の C++ の ✗ のうち、スレッド（XR-053）より前に置いたもの）
- 日付: 2026-12-14
- 元: agentic-coding-notes の docs/feature-parity.md（「列の高階の処理」が △。`find_if` など関数を渡すもの・`<numeric>` は ✗）。台帳 XR-053 の「C++ は表の順で `<numeric>`・`<functional>`・スマートポインタの後」。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

`<algorithm>` は、`sort`・`find`・`count`・`max_element` などの、関数を受け取らないものだけが使えた。開発では、ラムダ式を渡す `find_if`・`count_if`・`any_of`・`all_of`・`for_each`・`transform` と、要素を消す決まった書き方 `v.erase(remove_if(…), v.end())`、`<numeric>` の `accumulate` をよく使う。エンジンは「標準ライブラリの関数 find_if は、まだ対応していません」と言っていた。

渡した関数はライブラリの中から呼ばれるので、ステップ実行で「いつ・何回・どの要素で」呼ばれるかを本物と同じにする必要がある（gdb との比較のテストもそれを調べる）。

## 決定

1. **使えるもの**
   - 関数を渡すもの：`find_if`・`find_if_not`・`count_if`・`all_of`・`any_of`・`none_of`・`for_each`・`transform`（範囲 1 つから書き込む先へ）・`remove_if`
   - 組で使う書き換えるもの：`fill`・`copy`・`remove`・`unique`
   - `<numeric>`：`accumulate`（最初の値だけ・関数も渡す）・`iota`・`gcd`・`lcm`（`#include <numeric>` が使える）
   - 範囲は `find` などと同じく、同じ `vector`・`string` の 2 つのイテレーターか、同じ配列の 2 つのポインタ。書き込む先は、要素の数を先に決めた `vector` のイテレーターか、配列のポインタ
2. **渡せる関数**：ラムダ式・関数の名前（多重定義は引数の合うもの）・関数へのポインタ・関数オブジェクト（`operator()` を書いたクラス。デストラクタのないもの）。ライブラリは要素を左辺値で渡すので、引数は要素の型の値か、要素への参照（`int &x` なら要素を書き換えられる）。関数オブジェクトは値で渡すので、ライブラリの中の写しが呼ばれる（`for_each` のあとも元のオブジェクトのフィールドは変わらない。本物と同じ）
3. **本物と同じ順・同じ回数に呼ぶ**：libstdc++ の手順をそのまま写す（`all_of` は `find_if_not`、`any_of`・`none_of` は `find_if` と同じく、答えが決まった所で止める。`remove_if` は最初に消す要素を探してから詰める。`unique` は `adjacent_find` のあとに詰める。`accumulate` は `init = init + *first`・`init = op(init, *first)`）。渡した関数のフレームには「ライブラリの中から呼んだ」印（ADR-044）を付け、gdb と同じ所で止まる
4. **要素を動かすもの**：`remove`・`remove_if`・`unique` は要素を `std::move` で詰めるので、動かした元の `string`（構造体の中の `string` も）は空になる（本物と同じ。消した後ろの要素が `""` に見える）。コピー・代入・デストラクタを書いたクラスの要素を書き換えるものは「まだ」（ライブラリの中の呼び出しを本物どおりに見せられない。`sort` と同じ）
5. **`accumulate` は最初の値の型で足す**：`accumulate(v.begin(), v.end(), 0)` は、小数の範囲でも足すたびに `int` に切り捨てる（本物と同じ。よくある誤りなので例 1 に入れた）。最初の値を `""` にして `string` を足すと、g++ と同じ誤り（`string("")` と書くよう説明する）
6. **誤りは g++ と同じ文面で止める**：渡した関数の引数が合わない（`no match for call to '(main()::<lambda(std::string)>) (int&)'`）、const の範囲・書き込む先を書き換える（ライブラリの中の書き込む式。`fill`・`copy` は `* __first`・`* __result`、`unique` は `* ++ __dest` など）、`remove` の値が比べられない、`gcd`・`lcm` に小数・`bool` を渡す（`static assertion failed`）
7. **未定義動作は止める**：書き込む先が短い（範囲の外）、重なる範囲の `copy`（書き込む先が読む範囲の中）、`accumulate`・`iota` の `int` のあふれ、`lcm` の結果のあふれ、`gcd`・`lcm` の引数の絶対値が表せない（`INT_MIN`）、値を入れていない要素を渡す、見つからなかったときの `end()` を使う
8. **広げないもの**（「まだ対応していません」）：`stable_sort`・`next_permutation`・`copy_if` などほかのアルゴリズム、`back_inserter`、2 つの範囲の `transform`、`unique` に等しさの関数を渡す、`for_each` の戻り値を使う、標準ライブラリの関数（`isdigit` など）をそのまま渡す（ラムダ式で包む）、名前の前の `::`（`::toupper`。前は「`::` の前に式が必要です」という誤った構文エラーだった）
9. **気づいている違い**：引数の型が合わない関数へのポインタを渡したときの英語の文面は、g++（`could not convert '__it.…::operator*()' from 'int' to …'`。イテレーターの形で変わる）と違う（日本語の説明は同じに止める）。引数の数が違うときは g++ と同じ `too few arguments to function`。`sort` の比べ方に関数へのポインタを渡したときの文面も g++ と違う（前から。型の書き方に空白が 2 つ入る）→ 引数の数・void・ポインタの場合と型の書き方は、下の追記（2026-12-14）で直した
10. **gdb との比較の道具**：範囲 `for` の初期化の前の隠れた参照が指すでたらめな `vector`・`deque` を読めないとき、そのコンテナを飛ばす（ADR-044 で `map`・`set` に入れた直し方を広げた）。関数の中で定義した構造体の `operator()` には gdb の道具がブレークポイントを置けないので、題材の関数オブジェクトは関数の外で定義する

## 利用者に見える例（tests/adr-examples.test.js の ADR-045 例 1〜3）

例 1：次のプログラムは、g++ と同じく `3 4 268`・`3 4`・`[ann][bob][] 2` と書く（`price` を `0` から足すと `int` に切り捨てて `3`、`0.0` から足すと `4`。`remove_if` で詰めたあと、動かした元の `string` は空）。

```cpp
#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> score = {72, 45, 90, 38, 61};
    int pass = count_if(score.begin(), score.end(), [](int s) { return s >= 60; });
    score.erase(remove_if(score.begin(), score.end(), [](int s) { return s < 40; }), score.end());
    cout << pass << " " << score.size() << " " << accumulate(score.begin(), score.end(), 0) << endl;
    vector<double> price = {1.5, 2.5};
    cout << accumulate(price.begin(), price.end(), 0) << " " << accumulate(price.begin(), price.end(), 0.0) << endl;
    vector<string> names = {"ann", "", "bob"};
    auto e = remove_if(names.begin(), names.end(), [](const string &t) { return t.empty(); });
    for (auto &t : names) cout << "[" << t << "]";
    cout << " " << (e - names.begin()) << endl;
    return 0;
}
```

例 2：ステップ実行で、9 行目の `count_if` と 10 行目の `remove_if` からは渡したラムダ式に 5 回ずつ（要素ごとに 1 回）、15 行目の `remove_if` からは 3 回入る（本物と同じ回数）。

例 3：`vector<int>` の `find_if` に `[](string s) { … }` を渡すと、g++ と同じ `no match for call to '(main()::<lambda(std::string)>) (int&)'`。`accumulate(v.begin(), v.end(), "")` で `string` を足すと `cannot convert 'std::__cxx11::basic_string<char>' to 'const char*' in assignment`（`string("")` と書くよう説明する）。`transform(s.begin(), s.end(), s.begin(), ::toupper)` は「まだ対応していません」。

## テスト

- `tests/cpp-cases/54_algorithms.cpp`：出力と gdb の変数の状態の列（渡したラムダ式・関数・関数オブジェクトの呼び出しも）を本物と比べる
- `tests/cpp-compile-errors/algo_*.cpp`（11 本）：g++ と行・文面を比べる
- `tests/ub.test.js`：決定 7 の 8 件
- `tests/unsupported/algo_*.cpp`（8 本）：`back_inserter`・2 つの範囲の `transform`・`::toupper`・`unique` の等しさの関数・`for_each` の戻り値・標準ライブラリの関数を渡す・写すコンストラクタのあるクラスの `remove_if`・`copy_if`（ADR-038 の `algo_find_if.cpp` から替えた）
- `tests/cpp.test.js`：関数へのポインタを渡す（g++ と同じ出力）、合わない関数へのポインタ・関数でない値・範囲の誤り
- ADR-030 例 1・ADR-038 例 4 の「まだ」の関数を、`find_if` から `stable_sort`・`copy_if` に替えた
- わざと壊す確認（mutation）：`find_if_not` の向き、動かした元の `string` を空にしない、`remove_if` の詰め始め、`unique` の戻り値、`accumulate` の型と関数の結果、関数オブジェクトを写さない、ライブラリの印、`iota` の増やし方、重なる `copy`、`lcm` のあふれ、const の範囲、`for_each` の戻り値 の 13 通り

## 結果

- 機能の比較表の「列の高階の処理」の C++ は、`stable_sort` など残りのアルゴリズムを除いて ✓。次はスマートポインタ、その後にスレッド（XR-053）

## 追記：sort の比べ方の誤りの英語の文面（2026-12-14。田中さん「ずれも直します」）

決定 9 の「`sort` の比べ方に関数へのポインタを渡したときの文面も g++ と違う」を直した。

- 関数・関数へのポインタ（関数オブジェクト・ラムダ式でないもの）の誤りは、g++ はライブラリの中の呼び出しの誤りとして知らせるので、同じ文面にした：引数が 2 つより多い `too few arguments to function`、少ない `too many arguments to function`、`void` を返す `void value not ignored as it ought to be`、要素が数で引数がポインタ `invalid conversion from 'int' to 'int*' [-fpermissive]`。行は `required from here` の行（利用者の `sort` の行）で、エンジンと同じ
- 関数へのポインタの型の書き方：gcc（C）は `int (*)(int,  int)`（空白 2 つ）、g++ は `int (*)(int, int)`（空白 1 つ）、引数のない関数は g++ では `bool (*)()`。`gppTypeName` を g++ の書き方にした（`sort` の文面だけでなく、`cannot convert 'int (*)(int, int)' to 'double*'` などにも効く）
- 残る違い：引数の型が要素から変換できない場合（`string` を受け取る関数など）の g++ の文面（`could not convert '__it1.…::operator*()' from 'int' to …`）は、まだ合わせていない（日本語の説明は同じに止める）
- 例とテスト：`tests/adr-examples.test.js` の「ADR-045 例 4（追記）」（直す前のコードで落ちることを確かめた）、`tests/cpp-compile-errors/sort_fn_*.cpp` 4 本（g++ と行・文面を比べる）、わざと壊す確認（mutation）2 通り
