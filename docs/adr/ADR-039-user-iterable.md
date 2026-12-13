# ADR-039: 自分のクラスに begin()・end() を書いて範囲 for で回す（クラスの中のクラス・auto の戻り値も）

- ステータス: 採用（2026-12-13、田中さん「2 段目の ADR-039 に進んでください」）
- 日付: 2026-12-13
- 元: 台帳 XR-048（自分の型を反復可能にする。C++ の分の 2 段目。1 段目は ADR-038 のイテレーター）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

C++ で自分の型を範囲 for（`for (int x : r)`）で回すには、クラスにメンバー関数 `begin()`・`end()` を書く。返すもの（イテレーター）は、ポインタ・`vector` のイテレーター・自分で書いたイテレーターのクラス（`operator*`・`operator++`・`operator!=` を書く）のどれでもよい。Python の `__iter__`・`__next__`、Java の `Iterable` と同じく、範囲 for の仕組みを説明するときに使う（台帳 XR-048。Py・Java・Rust の分は済み）。

試すと、範囲 for のほかに 3 つ足りなかった（田中さんに尋ね、「(a)(b)(c) すべて」を選んだ。2026-12-13）：

- (a) イテレーターのクラスの単項の `operator*`（`*it`）を誤りと言っていた。`operator->`（`it->x`）は「まだ対応していません」
- (b) イテレーターのクラスをクラスの中に書く形（`class List { struct Node {…}; class Iterator {…}; … };`）を、誤った文面「フィールドの名前がありません」で止めていた
- (c) `auto begin() { return v.begin(); }` の `auto` の戻り値を誤りと言っていた

## 決定

1. **範囲 for**：範囲の式の型が、メンバー関数 `begin()`・`end()` を持つクラスなら、C++ の決まりどおり `auto &&__range = 範囲; auto __begin = __range.begin(); auto __end = __range.end(); for (; __begin != __end; ++__begin) { 変数 = *__begin; 本体 }` と読む。`begin()`・`end()`・`operator!=`・`operator++`・`operator*` は、利用者の関数としてフレームを作って呼び、呼ばれる順も g++ と同じ（`begin`・`end`・`!=`・`*`・本体・`++`・`!=`・…）。隠れた変数（`__begin` など）は変数のビューに出さない（gdb も `__for_begin` などを見せない）。イテレーターは、ポインタ・`vector` などのイテレーター（ADR-038）・自分で書いたクラスのどれでもよく、隠れた式をふつうの式として調べるので、型の規則・エラーの文面は、自分で `*it`・`++it`・`it != e` と書いたときと同じになる
2. **範囲 for の決まり**：`const` の範囲には `const` のメンバー関数の `begin()`・`end()` が要る。値を返す `operator*` は、書き換えられる参照（`int &x`）で受け取れない。構造化束縛（`for (auto &[x, y] : path)`）も使える。範囲が一時的なオブジェクト（`for (int x : Range(1, 5))`）なら、ループの終わりまで残す
3. **単項の `operator*`・`operator->`**：自分のクラスに書ける。`it->x` は `(it.operator->())->x` と読み、返したものがまたクラスなら、その `operator->` を続けて呼ぶ（C++ の決まり）
4. **クラスの中のクラス**：`struct Iter { … };`・`struct Node { … } *head;` をクラスの中に書ける。型の名前は `Range::Iter`（g++・gdb と同じ）で、外からは `Range::Iter`、クラスの中（メンバー関数の本体も）では `Iter` と書ける。`Range::Iter{1}`・`List::Iterator(p)` で作れる。中のクラスのメンバー関数は、外のクラスの `private` のメンバーも使える（C++11 の決まり）
5. **クラスの中の型の別名**：`using iterator = int *;`・`typedef int *iterator;` をクラスの中に書ける。外からは `Bag::iterator`
6. **`auto` の戻り値**：ふつうの関数・メンバー関数の戻り値に `auto`・`auto &` を書ける。最初の `return` の式の型で決まる（イテレーターは g++ と同じく名前を落とす。ADR-038）。`return` のない関数は `void`。呼び出しが本体より前（宣言だけの関数・クラスの中で後ろに書いたメンバー関数）・最初の `return` より前の再帰は、g++ と同じく `use of 'auto f()' before deduction of 'auto'`。`return` で型が違えば `inconsistent deduction for auto return type: 'int' and then 'double'`
7. **まだ対応していないもの**（「まだ対応していません」と言う）：ふつうの関数の `begin(r)`・`end(r)` で回す範囲 for、デストラクタ・写すコンストラクタを書いたイテレーターのクラスの範囲 for、クラスの中の `enum`、`const` の有無だけが違う `begin()`・`begin() const` の多重定義（前から）、`it.operator->()` のように演算子の関数を名前で呼ぶこと

## 利用者に見える例（tests/adr-examples.test.js の ADR-039 例 1〜4）

例 1：次のプログラムは、g++ と同じく `6 30 6`・`ann bob ` と書く。

```cpp
#include <iostream>
#include <vector>
#include <string>
using namespace std;
class Range {
    int lo, hi;
public:
    Range(int a, int b) : lo(a), hi(b) {}
    struct Iter {
        int cur;
        int operator*() const { return cur; }
        Iter &operator++() { ++cur; return *this; }
        bool operator!=(const Iter &o) const { return cur != o.cur; }
    };
    Iter begin() const { return Iter{lo}; }
    Iter end() const { return Iter{hi}; }
};
class Bag {
    int data[3] = {3, 1, 4};
public:
    using iterator = int *;
    iterator begin() { return data; }
    iterator end() { return data + 3; }
};
class Team {
    vector<string> names;
public:
    Team() {
        names.push_back("ann");
        names.push_back("bob");
    }
    auto begin() const { return names.begin(); }
    auto end() const { return names.end(); }
};
int main() {
    int sum = 0;
    for (int x : Range(1, 4)) {
        sum += x;
    }
    Bag b;
    for (int &x : b) {
        x *= 10;
    }
    Range::Iter it = Range(5, 9).begin();
    ++it;
    cout << sum << " " << *b.begin() << " " << *it << endl;
    for (const string &s : Team()) {
        cout << s << " ";
    }
    cout << endl;
    return 0;
}
```

例 2：`Range` の中に `Iter` を書き、`begin()` が `Iter{1}`、`end()` が `Iter{3}` を返すとき、`for (int x : r) { sum += x; }` を実行すると、呼び出しは `Range::begin`・`Range::end`・`Range::Iter::operator!=`・`Range::Iter::operator*`・`Range::Iter::operator++`・`Range::Iter::operator!=`・`Range::Iter::operator*`・`Range::Iter::operator++`・`Range::Iter::operator!=` の順に見える。`main` の変数に出るのは `r`・`sum`・`x` だけ（`__begin` などは出ない）。`Range::Iter i = r.begin();` の型の欄は `Range::Iter`。

例 3：イテレーターのクラスに `operator++` がない・`operator*` がない・`operator!=` がないときは、g++ と同じく `no match for 'operator++' (operand type is 'Iter')` などで止まる。`int operator*()` のクラスを `for (int &x : r)` で回すと `cannot bind non-const lvalue reference of type 'int&' to an rvalue of type 'int'`。`auto f();` を本体より前で呼ぶと `use of 'auto f()' before deduction of 'auto'`。

例 4：ふつうの関数の `int *begin(Bag &b)`・`int *end(Bag &b)` で回す範囲 for、デストラクタを書いたイテレーターのクラスの範囲 for、クラスの中の `enum Color { RED, GREEN };` は「まだ対応していません」と言う。

## テスト

- 本物と比べる：`tests/cpp-cases/46_user_iterable.cpp`（g++ の出力と、gdb の変数の状態の変化。クラスの中のイテレーターのクラス・連結リスト・ポインタ・`auto` で `vector` のイテレーターを返すもの・構造化束縛・`continue`・`break`・`operator->`）。gdb は、本体の後に for の行に戻ってから `operator++` に入るので、エンジンも for の行の調べ（`RangeCheck`）の中で `++__begin` と `__begin != __end` を呼ぶ
- g++ と同じエラー：`tests/cpp-compile-errors/` の range_no_increment・range_rvalue_ref・range_const_begin・range_private_begin・auto_return_before・auto_return_mixed と、見つけて直したもの（下）の const_ref_result・int_to_pointer・pointer_mismatch・void_value
- まだ対応していないもの：`tests/unsupported/range_nonmember_begin.cpp`・`range_iter_dtor.cpp`・`class_enum.cpp`
- 例 1〜4：`tests/adr-examples.test.js`（4 つとも、直す前のコードで失敗することを確かめた）

## 作業で見つけて直したこと

- `const int &get() const` のように `const` の参照を返す関数の結果に代入する（`b.get() = 3`）のを、止めていなかった。g++ と同じく `assignment of read-only location 'b.Box::get()'` で止める
- C++ で、ポインタと整数の間の変換・指す先の違うポインタの変換（`char *q = y;`・`c = p;`・`g(y)`）を、gcc（C）の文面で知らせていた。g++ の文面（`invalid conversion from 'int' to 'char*' [-fpermissive]`・`cannot convert 'int*' to 'char*' in assignment`）にした
- `void` の関数の結果を値として使う（`int x = f();`）のを、`incompatible types when initializing type 'int' from type 'void'` と言っていた。gcc・g++ と同じく `void value not ignored as it ought to be`（引数なら `invalid use of void expression`）にした
- クラスの中の `enum` を、誤った文面「フィールドの名前がありません」で止めていた。「まだ対応していません」にした
