# ADR-023: static のメンバー（データメンバー・メンバー関数）を動かす

- ステータス: 採用（2026-12-05、田中さんが次の作業に「static のメンバー」を選んだ）
- 日付: 2026-12-05
- 元: マニュアルの「まだ使えないもの」（オブジェクトの数を数える `static int count;` は、教材によく出る）

## 背景

クラスの中に `static` を書くと、エンジンは「static のメンバー はまだ対応していません」で止まっていた（static のメンバー関数は `this` のある普通のメンバー関数として扱い、`Counter::total()` とオブジェクトなしで呼ぶと誤りとしていた）。

g++ の決まり（C++17）：

| 書き方 | 意味 |
|---|---|
| `static int count;`（クラスの中）＋ `int Counter::count = 0;`（クラスの外） | オブジェクトでなくクラスに 1 つだけある変数。クラスの外の定義がないと、使ったときにリンクのエラー `undefined reference to `Counter::count'` |
| `static const int LIMIT = 10;`・`static constexpr double RATE = 0.5;`・`static inline int n = 0;` | クラスの中で値を決める（const の整数・constexpr・inline だけ。ほかは `ISO C++ forbids in-class initialization of non-const static member` など） |
| `Counter::count`・メンバー関数の中の `count`・`a.count`・`p->count` | どれも同じ 1 つの変数 |
| `static int total();` | `this` のないメンバー関数。`Counter::total()`・`a.total()` で呼ぶ。中でフィールドや `this`、static でないメンバー関数は使えない |

gdb は、オブジェクトの値に static のメンバーを含めない（`{id = 1}`）。

## 決定

1. static のデータメンバーは、名前が `Counter::count` の大域の変数にする（gdb と同じ名前）。メモリのビューでは global の欄に `int Counter::count` と出る。オブジェクトの箱には出さない（`parse.js` の `staticMember`、`check.js` の `staticOf`・`useStatic`・`staticDefinition`）
2. クラスの中で値を決めたもの（const の整数・constexpr・inline）は、クラスの定義のすぐ後に大域の変数の宣言を作る。そうでなければ、クラスの外の `int Counter::count = 0;`（値を書かなければ 0）が定義
3. `Counter::count`・メンバー関数の中の `count`・`a.count`・`p->count`・`this->count` は、どれも大域の変数 `Counter::count` を指す名前に書き換える。private のものをクラスの外から使えば、g++ と同じ文面のエラー
4. static のメンバー関数は `this` を持たない（フレームに `this` の行がない）。`Counter::total()` はどこからでも、`a.total()` はオブジェクトを使わずに呼ぶ。中でフィールド・`this`・static でないメンバー関数を使えば、g++ と同じ文面のエラー。クラスの外の定義（`int Counter::getCount() { … }`）は、クラスの中の宣言の `static` を引き継ぐ
5. エラーは g++ と同じ文面（`tests/cpp-compile-errors/static_*.cpp` の 9 つ）。定義のないものを使ったときは、リンクのエラーの文面 `undefined reference to `Counter::count'`
6. まだ対応していないもの（「まだ対応していません」で止める）：数の型でない static のメンバー（`static string name;`）、クラステンプレートの static のメンバー、変数でない式から使うこと（`make().n`）

確かめ方：`tests/cpp-cases/36_static_members.cpp`（数える・平均・constexpr・inline・private・派生クラスから・クラスの外の定義のメンバー関数・`a.getCount()`・`p->getCount()`）を g++ の出力と gdb の変数の状態の変化と比べる（直す前は止まった）。

## 利用者に見える例（tests/adr-examples.test.js の ADR-023 例 1〜4）

```cpp
class Counter { public: Counter() { count++; } static int total() { return count; } static int count; };
int Counter::count = 0;

Counter a; Counter b;
cout << Counter::count << a.count;   // 例 1：22 と出る。メモリのビューの global に int Counter::count 2。a の箱の中にはない
int n = Counter::total();            // 例 2：オブジェクトなしで呼べる。Counter::total のフレームに this の行がない
// 例 3：int Counter::count = 0; がないと「static のメンバー Counter::count の定義がありません」（undefined reference to `Counter::count'）
// 例 4：static int f() { return k; }（k はフィールド）は invalid use of member 'C::k' in static member function
```

例 1〜4 は、直す前のコードで失敗することを確かめた。

## 影響

- `parse.js`（`staticMember`・クラスの外の `int Counter::count` の定義・`ScopedIdentifier` を宣言子に数える・メンバー関数の `isStatic`）、`check.js`（名前の引き方・呼び出し・定義・リンクのエラー）、`interpreter.js`（static のメンバー関数に `this` を作らない）
- 画面は変えていない（大域の変数の欄に `Counter::count` の名前で出る）
- 確かめる中で見つけたこと（別に直す）：`const int X = 1;` の `X = 2;`（const の変数への代入）を止めていない。g++ はエラー（`assignment of read-only variable 'X'`）
