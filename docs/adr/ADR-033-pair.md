# ADR-033: pair（`<utility>`）と、式の中の `{ }`・`emplace_back` を動かす

- ステータス: 採用（2026-12-13、田中さんが「残りは表の順番どおり pair から進めてください」と決めた）
- 日付: 2026-12-13
- 元: 台帳 XR-049（キュー・スタック・優先度つきキュー・集合）の前に要るもの。`priority_queue<pair<int, int>>`（ダイクストラ法の定番）には pair が要る。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：授業でよく使うものだけでなく、開発でよく（ときどき）使うものも扱う側に数える

## 背景

`pair<int, int>`・`make_pair` は、授業でも開発でもよく使う（座標・(距離, 頂点) の組・関数から 2 つの値を返す）。エンジンは `map` の要素の中では pair（`first`・`second` の構造体）を作っていたが、自分で `pair<…>` と書くと「テンプレート pair<int, int> はまだ対応していません」と言っていた。

pair を使う定番の書き方は、次の 2 つとも一緒に使う。どちらも、pair の前から動いていなかった（構造体でも同じ）。

- 式の中の `{ }`：`return {a / b, a % b};`・`v.push_back({x, y});`・`p = {1, 2};`・`f({1, 2})`（C++ のコピーリスト初期化）。エンジンは「{ … } は宣言の初期化だけで使えます」と言っていた
- `v.emplace_back(x, y)`：「vector のメソッド emplace_back は、まだ対応していません」と言っていた

## 決定

1. **`pair<A, B>`（`std::pair` も）を、`first`・`second` の 2 つのフィールドの構造体として動かす**。画面での見え方は構造体・map の要素と同じ（型の欄は `pair<int, string>`。画面の部品は変えない）
   - 作り方：`pair<int, int> p;`（宣言しただけでも `first`・`second` は 0。本物の値の初期化と同じ）・`p(1, 2)`・`p{1, 2}`・`p = {1, 2}`・`p(q)`・`pair<int, int>(1, 2)`・`make_pair(1, 2)`
   - `make_pair(a, b)` の型は `a`・`b` の型（文字列リテラルは `const char *`）。型の違う pair へは、`first`・`second` をそれぞれ変換して入れる（`pair<string, int> d = make_pair("alice", 85);`）。map の要素の pair を `pair<string, int>` の変数に写すのも同じ
   - `pair<const string, int>` は map の要素の型（`first` は const）。`for (pair<const string, int> &kv : m)` で map の要素を書き換えられる
   - 比べる演算 `==`・`!=`・`<`・`>`・`<=`・`>=`：`<utility>` の定義どおり（`==` は両方が等しい、`<` は `x.first < y.first || (!(y.first < x.first) && x.second < y.second)`）。`first`・`second` が数・文字列・pair の、同じ型の pair どうし
   - 比べ方の関数を渡さない `sort`（`first` の順、等しければ `second` の順）・`max`・`min`・`swap`
   - 構造体として使えるもの（配列の要素・vector・map の値・構造体のフィールド・ポインタ・参照・範囲 for の構造化束縛 `for (auto [a, b] : v)`）は、pair でもそのまま使える
2. **式の中の `{ }` を、入れる先の型の値を作る式にする**（C++）：`return {…};`（戻り値の型）・`x = {…};`（左の型）・関数の引数（引数の型。同じ名前の関数が 1 つのとき）・`push_back({…})`（要素の型）。入れる先がクラス・構造体・pair・vector・map・string なら、その型を作る（`P{…}` と同じ）。数・ポインタは `{ x }` の `x`、`{}` は 0（`return {};` も書ける）。値が 2 つ以上なら g++ と同じ誤り（`cannot convert '<brace-enclosed initializer list>' to 'int' in assignment`）。それ以外の場所の `{ }` は、g++ と同じく誤り（`expected primary-expression before '{' token`）
3. **`v.emplace_back(引数)` を動かす**：引数から要素を作って後ろに足す（pair は `(first, second)`、クラスはコンストラクタ、vector・string は `( )` の作り方、数は値 1 つ（なければ 0））。一時的な値を作らないので、デストラクタは呼ばれない（本物と同じ）。コンストラクタのない構造体に値を並べて渡すのは、C++17 の g++ と同じく誤り（g++ の最初のエラーの文面 `new initializer expression list treated as compound expression [-fpermissive]`）
4. **書き方の誤りは g++ と同じ文面で止める**：`cout << p`（`no match for 'operator<<'`）・`pair<int, int> p(1)`（`no matching function for call to 'std::pair<int, int>::pair(int)'`）・`p = {1, 2, 3}` などの値の数・型の違う pair の比べ・`p.third`（`'struct std::pair<int, int>' has no member named 'third'`）・型の合わない変換（g++ は同じ所を `[...]` と書く：`conversion from 'pair<int,[...]>' to non-scalar type 'pair<std::__cxx11::basic_string<char>,[...]>' requested`）・const の pair のフィールドへの代入・`for (pair<string, int> &kv : m)`（キーが const でない）
5. **広げないもの**（「まだ対応していません」と言う）：
   - `p.swap(q)`（`swap(p, q)` は動く）・`get<0>(p)`・`tie`・`tuple`
   - `< >` を書かない `pair p(1, 2);`（C++17 のクラステンプレートの引数の推論）
   - `first`・`second` が数・文字列・pair でない pair（`pair<int, vector<int>>` など）の比べと `sort`
   - 同じ名前の関数が 2 つ以上あるときの、引数の `{ }`。数・クラス・pair・vector・map・string のほかの型（ストリームなど）の値を `{ }` で書くこと
   - 範囲 for の外の構造化束縛の宣言 `auto [a, b] = p;`（ADR-029 の決定 6 のまま。`priority_queue` の `auto [d, u] = pq.top();` で要るので、XR-049 で決める）

## 利用者に見える例（tests/adr-examples.test.js の ADR-033 例 1〜4）

例 1：次のプログラムは、g++ と同じく `3 2` と `1a 1z 3c` と書く。

```cpp
#include <iostream>
#include <utility>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;
pair<int, int> divmod(int a, int b) {
    return {a / b, a % b};
}
int main() {
    pair<int, int> q = divmod(17, 5);
    cout << q.first << " " << q.second << endl;
    vector<pair<int, string>> v;
    v.push_back({3, "c"});
    v.push_back(make_pair(1, "z"));
    v.emplace_back(1, "a");
    sort(v.begin(), v.end());
    for (const auto& e : v) {
        cout << e.first << e.second << " ";
    }
    cout << endl;
    return 0;
}
```

例 2：例 1 を最後まで進めると、`main` のフレームに `q`（型の欄は `pair<int, int>`、`first = 3`・`second = 2`）と、要素が `pair<int, string>` の `v` が表示される（構造体と同じ見せ方）。`pair<int, int> z;` は、宣言の直後から `first = 0`・`second = 0`（? にならない）。

例 3：書き方の誤りは g++ と同じ文面で止める。`cout << p;` → `no match for 'operator<<' (operand types are 'std::ostream' {aka 'std::basic_ostream<char>'} and 'std::pair<int, int>')`、`pair<int, int> p(1);` → `no matching function for call to 'std::pair<int, int>::pair(int)'`、`pair<string, int> p = make_pair(1, 2);` → `conversion from 'pair<int,[...]>' to non-scalar type 'pair<std::__cxx11::basic_string<char>,[...]>' requested`。

例 4：`p.swap(q)`・`get<0>(p)`・`pair p(1, 2);`・`pair<int, vector<int>>` の比べは「まだ対応していません」と言う（誤りとは言わない）。

## テスト

- 本物と比べる：`tests/cpp-cases/40_pair.cpp`（g++ の出力と、gdb の変数の状態の変化）。`pair` の値の初期化（0）をわざと外すと、gdb との比べが落ちることを確かめた
- g++ と同じエラー：`tests/cpp-compile-errors/pair_*.cpp`（14 本）・`brace_*.cpp`（2 本）
- まだ対応していないもの：`tests/unsupported/pair_*.cpp`（5 本）・`brace_stream.cpp`
- 例 1〜4：`tests/adr-examples.test.js`（直す前のコードで失敗することを確かめた）
