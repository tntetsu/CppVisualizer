# ADR-024: const の変数・引数・参照・オブジェクトへの代入を止める

- ステータス: 採用（2026-12-05、田中さんが「const の変数への代入から」を選んだ。const へのポインタは次）
- 日付: 2026-12-05
- 元: ADR-023 の「影響」（static const のメンバーを確かめる中で見つけた）

## 背景

C・C++ とも、エンジンは `const` をまったく確かめていなかった。gcc・g++ はコンパイルエラーにするのに、エンジンは書き換えて動いた（本物と違うプログラムを、正しいプログラムとして見せていた）：

| 書き方 | gcc・g++ のエラー | 直す前のエンジン |
|---|---|---|
| `const int X = 1;` の `X = 2;`・`x++` | `assignment of read-only variable 'X'`・`increment of …` | 書き換えた |
| `int f(const int a) { a = 3; … }` | `assignment of read-only parameter 'a'` | 書き換えた |
| `const int a[3]` の `a[i + 1] = 5;` | `assignment of read-only location 'a[i + 1]'`（g++ は `'a[(i + 1)]'`） | 書き換えた |
| `const struct P p` の `p.x = 5;` | `assignment of member 'x' in read-only object`（g++ は `'P::x'`） | 書き換えた |
| `void f(const int &r) { r = 0; }` | `assignment of read-only reference 'r'` | 書き換えた |
| `int get() const { count++; … }` | `increment of member 'Counter::count' in read-only object` | 書き換えた |
| `const int *p` の `*p = 2;` | `assignment of read-only location '*p'` | 書き換えた（この ADR では直さない） |

## 決定

1. 代入（`=`・`+=` など）と `++`・`--` の左辺が書き換えられない場所なら、gcc（C）・g++（C++）と同じ文面のコンパイルエラーにする（`check.js` の `lvalue`・`readOnly`・`gccText`）。書き換えられない場所：
   - const の変数（大域・局所・static のメンバー `C::N`）と const の引数。ただし、ポインタの変数とポインタの配列（`const int *p`・`const char *names[3]`）は除く（const は指す先に付いていて、変数そのものは書き換えられる）
   - const の参照（`const int &r`）
   - const のオブジェクト・const の参照のオブジェクトのフィールド（`p.x`・`q.x`）、const のメンバー関数の中の自分のフィールド（`count`・`this->count`）
   - 上のものの配列の要素（`a[1]`・`p.a[1]`）
2. 場所の書き方は gcc・g++ に合わせる（g++ は添字の式をかっこで囲み `a[(i + 1)]`、フィールドにクラスの名前を付ける `p.P::a[1]`）
3. まだ確かめないもの（次に直す）：const へのポインタの指す先（`*p = 2`・`p->x = 2`）、const の string・vector・map・クラスのオブジェクトの書き換え（`s = "b"`・`v.push_back(1)`・const でないメンバー関数の呼び出し）、`const int *` を `int *` に入れること

確かめ方：`tests/compile-errors/const_*.c` の 4 つ、`tests/cpp-compile-errors/const_*.cpp` の 4 つを gcc・g++ の最初のエラーと比べる。

## 利用者に見える例（tests/adr-examples.test.js の ADR-024 例 1〜4）

```c
const int LIMIT = 10;
LIMIT = 20;                 // 例 1：「LIMIT は const の変数なので、代入することはできません」（assignment of read-only variable 'LIMIT'）
const int *p = &y;  p = &y; // 例 3：止めない（const は指す先）。const char *names[2] の names[0] = "c"; も止めない
```

```cpp
int get() const { count++; return count; }   // 例 2：increment of member 'Counter::count' in read-only object
void reset(const int &r) { r = 0; }          // 例 4：assignment of read-only reference 'r'
```

例 1・2・4 は、直す前のコードで失敗することを確かめた。例 3 は止めすぎないことの確かめで、直す前から通る（最初の作りで `names[0] = "c";` を誤って止めたので足した。わざと壊す確認で、ポインタの配列を区別しないと例 3 が失敗することを確かめる）。

## 影響

- `check.js`（`lvalue`・`readOnly`・`gccText`、変数・static のメンバーの束縛に `isConst`）。画面は変えていない
- 前から正しく動いていたプログラムは変わらない（gcc・g++ がエラーにするものだけを止める。全サンプル・全テストケースで確かめた）
