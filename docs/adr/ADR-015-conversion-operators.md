# ADR-015: 型変換の演算子と C++ のキャスト

- ステータス: 採用（Phase 10）
- 日付: 2026-11-30

## 背景

Phase 9 までは、型変換の演算子（`operator int() const`）を「関数の定義が正しくありません」という紛らわしい構文エラーにしていた。`@lezer/cpp` は型変換の演算子を、戻り値の型を前に書かない別の形（`OperatorCast`）で読むためである。C++ のキャストのうち `int(x)`（関数形式）と `static_cast<int>(x)` も、まだ使えなかった（C 形式の `(int)x` だけ）。

型変換の演算子は、単位を持つ値（`Meter` を `int` として使う）や、状態を真偽として使う（`explicit operator bool()` で `if (f)` と書く）例でよく出てくる。`explicit` の演算子は暗黙には使われず、`static_cast<bool>(f)` か条件の中でだけ使える。本物の C++ では、変換は `Meter::operator int()` の呼び出しになり、gdb はそのフレーム（`Meter::operator int() const`）で止まる。

## 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-015 例 1〜3）。本物との比較は `tests/cpp-cases/27_conversion.cpp`（g++ の出力、gdb の変数の状態、`-Wall` の警告）、コンパイルエラーの文面は `tests/cpp-compile-errors/conv_*.cpp`、まだ扱わないものは `tests/cpp.test.js`。

```cpp
class Meter { int v; public: Meter(int x) : v(x) {} operator int() const { return v; } };
Meter m(5);
int b = m + 1;               // 例 1：Meter::operator int のフレーム。式評価は m + 1 → 5 + 1 → 6
int c = twice(m);            //       引数・return・代入・cout << m でも同じ

class Flag { … explicit operator bool() const { return on; } };
if (f) { … }                 // 例 2：条件の中では explicit operator bool を使う（!f・f && x も）
bool b = f;                  //       「Flag の値を bool に変換できません（operator bool は explicit なので、static_cast<bool>(…) と書いて…）」
bool g = static_cast<bool>(f);   //   （g++：cannot convert 'Flag' to 'bool' in initialization）

int z = int(2.7);            // 例 3：int(x)・static_cast<int>(x) は (int)x と同じキャスト
long x = two;                //       operator int と operator double の両方があると「どれを使うか決まりません」
                             //       （g++：conversion from 'Two' to 'long int' is ambiguous）
```

## 決定

- **定義**：クラスの中の `operator T() [const]` と `explicit operator T() [const]`。T は数の型（`bool` を含む）だけ。名前は `operator int`（gdb の関数名と同じ）。引数は書けない。数の型でない型（`operator string()`・ポインタ）と、クラスの外での定義（`M::operator int() const { … }`）は「まだ対応していません」
- **変換する所**：初期化・代入・引数・`return`（暗黙）、条件（`if`・`while`・`for`・`?:`・`!`・`&&`・`||`。`explicit` の演算子も使う）、演算子（`m + 1`・`m > 3`・`x += m`・`cout << m`。合う演算子の関数がないときだけ。ADR-012 の関数が先）、キャスト（`(int)m`・`int(m)`・`static_cast<int>(m)`。`explicit` も使う）
- **選び方**：演算子の返す型から変換の先への変換が、同じ型・格上げ（`bool`・`char`・`short` → `int`、`float` → `double`）・そのほか、の順に良いものを選ぶ（g++ と同じ）。決まらなければ g++ と同じ文面で止める。演算子のオペランドは変換の先が決まらないので、型変換の演算子が 1 つのときだけ使う（2 つ以上なら `ambiguous overload for 'operator+'`）
- **実行と表示**：変換する式のノードを、型変換の演算子の呼び出しのノード（`operator()` と同じ演算子の関数の呼び出し。ADR-014）に書き換える。式評価のビューには、元の式の場所に変換した値の行が出る
- **誤りの文面**：クラスの値を数にできないとき（演算子がない・`explicit` しかない）は、g++ の `cannot convert 'Flag' to 'bool' in initialization`（`in return`・`in assignment`、引数は何も付けない）。日本語の説明には、`explicit` なら `static_cast<…>(…)` の書き方を、演算子がないなら `operator int()` を書けば変換できることを添える。これまでは C の文面（`incompatible types when …`）だった
- **キャスト**：`int(x)`（数の型の 1 語）と `static_cast<T>(x)`（T は数の型）を、C 形式のキャストと同じに扱う。ポインタなどへの `static_cast` は「まだ対応していません」

## 理由

- 演算子の関数の呼び出しの仕組み（`callOperator`）がそのまま使え、gdb のフレーム・式評価のビューの見え方も、ほかの演算子の多重定義とそろう
- 変換する所ごとに呼び出しの節点を作るより、変換の検査（`convertible`・`cond` など）が受け取る式のノードを、その場で書き換えるほうが、変換する所の数だけ変更を増やさずに済む

## 影響

- 型変換の演算子のない C++ のクラスの値を数として使ったときの誤りの文面が、C の文面から g++ の文面に変わった（`tests/cpp-compile-errors/conv_none_*.cpp`）
- 画面は変えていない
