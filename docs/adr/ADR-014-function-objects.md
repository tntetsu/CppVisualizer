# ADR-014: 関数オブジェクト（operator()）

- ステータス: 採用（Phase 9）
- 日付: 2026-11-30

## 背景

Phase 8 までは、`operator()` の多重定義を「まだ対応していません」で止めていた（ADR-012）。理由は 2 つあった。クラスのオブジェクトを呼ぶ式（`add5(3)`）を扱っていなかったこと。gdb との比較の道具が、gdb の書く `operator()` をすべてラムダ式の本体と見なしていたこと。

`operator()` を書いたクラスのオブジェクト（関数オブジェクト）は、`sort` の比べ方としてよく使う（`sort(v.begin(), v.end(), Desc())`）。状態を持つ関数（`Counter c; c(); c();`）や、値を覚えておく関数（`Add add5(5); add5(3)`）の例にもなる。

本物の C++ では、`f(1)` は `f.operator()(1)` の呼び出しになり、gdb は `Add::operator()` のフレームで止まる。`std::sort` は、比べ方の関数オブジェクトを値で受け取り、中でコピーしながら渡していく（libstdc++ 13。`__introsort_loop` の再帰・`__final_insertion_sort` などが、それぞれのコピーを持つ）。

## 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-014 例 1〜3）。本物との比較は `tests/cpp-cases/26_functor.cpp`（g++ の出力、gdb の変数の状態）、コンパイルエラーの文面は `tests/cpp-compile-errors/functor_*.cpp`、まだ扱わないものは `tests/cpp.test.js`。

```cpp
class Add { int base; public: Add(int b) : base(b) {} int operator()(int x) const { return base + x; } };
Add add5(5);
int r = add5(3);                     // 例 1：Add::operator() のフレーム（this は &add5、x は 3）。式評価は add5(3) → 8
Counter c;  c();  c();               //       フィールドを書き換える operator() も呼べる（c の count が 1、2 と変わる）

sort(v.begin(), v.end(), Desc());    // 例 2：Desc::operator() を、libstdc++ と同じ順に呼ぶ（{5, 1, 4, 2, 3} なら (1, 5)・(1, 5)・(4, 5)…）

Point p = {1};  p(2);                // 例 3：operator() がなければ「no match for call to '(Point) (int)'」（g++ と同じ）
sort(v.begin(), v.end(), count);     //       フィールドを書き換えうる関数オブジェクト（const のない operator() とフィールド）は
                                     //       「operator() に const を付けます」で止める（まだ対応していない）
```

## 決定

- **呼び出し**：呼ばれる式の型がクラスなら、`operator()` の呼び出しにする（演算子の多重定義と同じ選び方。ADR-012）。オブジェクトは変数・参照・一時的なオブジェクト（`Add(10)(1)`）のどれでもよい。合うものがなければ、g++ と同じ `no match for call to '(Add) (…)'` で止める（`operator()` がないときと、引数が合わないときで日本語の説明を分ける）
- **sort**：比べ方に関数オブジェクトを渡せる。要素を 2 つ受け取る `operator()` を、libstdc++ と同じ順に呼ぶ（stdsort.js。ADR-010 の追記）。本物はライブラリの中で関数オブジェクトをコピーしながら使うので、フィールドを書き換える関数オブジェクトは、呼び出しごとに別のコピーが変わる。これを本物どおりに見せるのは手間に見合わないので、**フィールドがあって `operator()` が `const` でない関数オブジェクト**と、**デストラクタのある関数オブジェクト**（ライブラリがコピーを作って壊す呼び出しが見える）は「まだ対応していません」で止める。受け付けるものはコピーしても同じなので、エンジンは渡したオブジェクトそのものを `this` にする
- **gdb との比較の道具**：gdb は関数オブジェクトの `operator()` を `Desc::operator()(int, int) const` と書く。`(` で切ると `Desc::operator` になるので、`operator()` までを名前にする。ラムダ式の本体（`operator()(int) const` で始まる）はこれまでどおり `lambda`
- 型変換の演算子（`operator int()`）は、まだ「まだ対応していません」

## 理由

- 演算子の多重定義の仕組み（`operatorCall`・`callOperator`）に、呼び出しの式を 1 か所足すだけで済む
- sort に渡す関数オブジェクトは、授業では `const` の `operator()` か、フィールドのないものがほとんど。状態を数える関数オブジェクトを sort に渡す例は、本物でも「数えた値が元のオブジェクトに残らない」という分かりにくい動きになるので、止めて説明するほうが学びやすい

## 影響

- `sort` の比べ方の種類に `functor` が増えた（`e.compare.kind`）
- 画面は変えていない

## 追記（2026-11-30）：型変換の演算子

型変換の演算子（`operator int()`）は ADR-015（Phase 10）で対応した。
