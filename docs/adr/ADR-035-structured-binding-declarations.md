# ADR-035: 構造化束縛の宣言（`auto [a, b] = p;`）を動かす

- ステータス: 採用（2026-12-13、田中さん「はい、構造化束縛の宣言から進めてください」）
- 日付: 2026-12-13
- 元: ADR-029 の決定 6（範囲 for の外の宣言は「まだ」）と、ADR-034 で残した `auto [d, u] = pq.top();`（台帳 XR-049 のダイクストラ法の定番の書き方）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

範囲 for の構造化束縛（`for (auto &[k, v] : m)`）は ADR-029 で動かしたが、範囲 for の外の宣言 `auto [d, u] = pq.top();`・`auto [q, r] = divmod(17, 5);` は「まだ対応していません」と言っていた。どちらも、`pair`・構造体を返す関数や `priority_queue` と一緒によく使う。

本物（g++ と gdb）では、名前は隠れたオブジェクトの部分を指す（pair を分けた名前は gdb では `&&` の参照、構造体・配列を分けた名前はその部分そのものとして見える）。gdb は名前の値を読むので、名前を「部分の値」として見せれば、変数の状態の変化は本物と同じになる。

## 決定

1. **関数の中の `auto [a, b] = 式;`・`auto &[a, b] = 式;`・`const auto &[a, b] = 式;`・`const auto [a, b] = 式;` を動かす**。分けられるものは範囲 for と同じ（pair・map の要素・public のフィールドだけで基底クラスのない構造体・配列）。名前の数・型の誤りの扱いも範囲 for と同じ（ADR-029 の決定 5）
2. **名前の見せ方は範囲 for と同じ**：`auto` なら部分の写し（名前を書き換えても元は変わらない）、`auto &`・`const auto &` なら元のオブジェクトの部分を指す参照（変数のビューの型の欄は `int &`、メモリのビューは部分への矢印）。`const auto &` に一時的な値（`f()` の戻り値）を渡したときは、隠れた箱に写して、その部分を指す
3. **1 つの宣言の文として 1 ステップで止まる**。初期化子を求めてから名前を作る（宣言の行の途中で名前を見せない。gdb と同じ）
4. **誤りは g++ と同じ文面**：一時的な値を `auto &` で受け取る（`cannot bind non-const lvalue reference of type 'std::pair<int, int>&' to an rvalue of type 'std::pair<int, int>'`）、`auto [a, b];`（`expected initializer before ';' token`）、`const auto [a, b]` の名前への代入（g++ は名前を隠れたオブジェクトへの参照として書くので `assignment of read-only reference 'b'`。範囲 for の `const auto [a, b]` も同じに直した）
5. **使わない宣言の注意も g++ と同じ**：どの名前も読みも書きもしないとき、参照と配列は `unused structured binding declaration`、構造体・pair の写しは `structured binding declaration set but not used`。写した値に後始末の要る中身（`string`・`vector`・デストラクタを書いたクラス）があれば言わない（g++ と同じ）
6. **広げないもの**（「まだ対応していません」と言う）：`( )`・`{ }` で初期化する形（`auto [a, b](p);`・`auto [a, b]{p};`）、関数の外・`static` の構造化束縛の宣言
7. **このとき見つけて直した前からの抜け**：`vector<vector<pair<int, int>>> adj = …;` のような 3 段に入れ子の標準ライブラリの型の宣言（関数の中）を、lezer が式の文と読み違え、`expected primary-expression before 'adj'` と言っていた。標準ライブラリのテンプレートの名前と `<` で始まり、型のあとに名前が続く文は、自前の解析器で宣言として読み直す（重み付きグラフの定番の型）
8. gdb の側（`tests/tools/trace_states.py`）は、`&&` の参照も参照先の値として読む（pair を分けた名前は `std::tuple_element<0, …>::type &&`）

## 利用者に見える例（tests/adr-examples.test.js の ADR-035 例 1〜5）

例 1：次のプログラムは、g++ と同じく `3 2`・`5ab 7`・`30item`・`9 4` と書く。

```cpp
#include <iostream>
#include <queue>
#include <string>
#include <utility>
#include <functional>
using namespace std;
struct Point {
    int x;
    int y;
};
pair<int, int> divmod(int a, int b) {
    return {a / b, a % b};
}
pair<int, string> lookup(int id) {
    return {id * 10, "item"};
}
int main() {
    auto [q, r] = divmod(17, 5);
    cout << q << " " << r << endl;
    pair<int, string> p(1, "a");
    auto [n, s] = p;
    n = 5;
    s += "b";
    auto &[first, second] = p;
    first = 7;
    cout << n << s << " " << p.first << endl;
    const auto &[price, name] = lookup(3);
    cout << price << name << endl;
    Point pt = {3, 4};
    auto &[x, y] = pt;
    x = 9;
    cout << pt.x << " " << y << endl;
    return 0;
}
```

例 2：例 1 を最後まで進めると、`main` のフレームに `n`（型の欄は `int`、値は 5）・`s`（`string`、`"ab"`）と、`first`（型の欄は `int &`。`p.first` を指し、値は 7）が表示される。`auto [d, u] = pq.top();` の `d`・`u` は、宣言の行を実行した後に現れる。

例 3：書き方の誤りは g++ と同じ文面で止める。`auto &[a, b] = f();`（`f` は pair を返す）→ `cannot bind non-const lvalue reference of type 'std::pair<int, int>&' to an rvalue of type 'std::pair<int, int>'`、`auto [a, b];` → `expected initializer before ';' token`、`const auto [a, b] = p; b = 3;` → `assignment of read-only reference 'b'`。

例 4：`pair<int, int> p(1, 2); auto [a, b] = p;` で `a`・`b` を使わないと、g++ と同じく「構造化束縛 [a, b] の名前を、どれもどこでも使っていません」と注意する（英語は `structured binding declaration set but not used`）。

例 5：`auto [a, b](p);`・`auto [a, b]{p};`・関数の外の `auto [a, b] = p;` は「まだ対応していません」と言う（誤りとは言わない）。

## テスト

- 本物と比べる：`tests/cpp-cases/42_structured_binding_decl.cpp`（g++ の出力・注意と、gdb の変数の状態の変化。`priority_queue` の `auto [d, from] = pq.top();` をくり返すダイクストラ法と、`vector<vector<pair<int, int>>>` を含む）
- g++ と同じエラー：`tests/cpp-compile-errors/sbdecl_*.cpp`（8 本）
- まだ対応していないもの：`tests/unsupported/sbdecl_*.cpp`（3 本）
- 例 1〜5：`tests/adr-examples.test.js`（直す前のコードで失敗することを確かめた）。ADR-029 例 4・ADR-034 例 5 の「まだ」の確かめは、この ADR に合わせて直した
