# ADR-027: const を指すポインタを、const を指さないポインタに入れることを止める

- ステータス: 採用（2026-12-05、田中さんが「const int * を int * に入れること」を選んだ）
- 日付: 2026-12-05
- 元: ADR-026 の「決定」6（まだ確かめないもの）

## 背景

ADR-026 で、const へのポインタを通した書き換え（`*p = 0`）を止めた。しかし、そのポインタを const を指さないポインタに入れ直せば（`int *q = p; *q = 0;`）、書き換えられた。g++ はこの入れ直しをエラーにし、gcc は警告を出す：

| 書き方 | gcc の警告 | g++ のエラー | 直す前のエンジン |
|---|---|---|---|
| `int *q = p;`（p は `const int *`） | `initialization discards 'const' qualifier from pointer target type` | `invalid conversion from 'const int*' to 'int*' [-fpermissive]` | 通した |
| `first = names[0];`（`const char *names[2]`） | `assignment discards …` | 同じ形 | 通した |
| `void doubleAll(int *a, int n)` に `const int *a` を渡す | `passing argument 1 of 'doubleAll' discards …` | 同じ形 | 通した |
| `char *firstChar(const char *s) { return s; }` | `return discards …` | 同じ形 | 通した |
| `strcpy(msg, buf)`・`free(p)`（msg・p が const を指す） | `passing argument 1 of 'strcpy' discards …` | `invalid conversion from 'const void*' to 'void*' …`（free） | 通した |
| `int *p = primes;`（`const int primes[3]`）・`int *q = &n;`（`const int n`） | `initialization discards …` | 同じ形 | 通した |

## 決定

1. const を指すポインタ（ADR-026 の `pointeeConst`）を、const を指さないポインタに、初期化・代入・引数・return で入れたら止める（`check.js` の `convertible`）。C は gcc の警告と同じ文面（`tests/stricter/` に置き、gcc の警告の行・文面と比べる。ADR-004 の追記と同じ考え）、C++ は g++ のエラーと同じ文面
2. 入れる先が const を指すかは、宣言から分かるときだけ確かめる（`toConst`）：変数の初期化（宣言の `const`。構造体の初期化子ではフィールドの `const`）、代入の左辺（変数・フィールド・配列の要素・`*` でたどれるもの。`knownConst`）、引数（関数の宣言の引数の `const`。標準ライブラリの関数は `CONST_PARAMS` の表。`paramConst`）、return（関数の戻り値の型の `const`。`parse.js` の `retConst`）。分からない所（vector・map の要素、関数へのポインタを通した呼び出し、メンバー関数の戻り値、メンバーの初期値）は確かめない。型には const の印がないので、分からない所で確かめると、正しいプログラムを止めてしまう
3. 止めないもの：const を指すポインタへ入れる・代入する、const を指さないポインタを const を指す引数に渡す（`printf`・`strlen`・`strcmp`・`sum(const int *a, …)`）、キャストで外す（`(int *)p`。gcc・g++ も通す）、2 段以上のポインタ（`const int **`）
4. まだ確かめないもの：C++ の `strchr` など、const を指すポインタを返す標準ライブラリの多重定義（g++ は `char *t = strchr(s, 'b');` をエラーにする）、C++ で文字列リテラルを `char *` に入れること（g++ は警告 `ISO C++ forbids converting a string constant to 'char*'`。エンジンは書き換えたときに実行時エラーにする）

確かめ方：`tests/stricter/const_discard_*.c` の 6 本を gcc の警告と、`tests/cpp-compile-errors/const_discard_*.cpp` の 4 本を g++ のエラーと比べる。止めすぎないことは `tests/cases/25_const_pointers.c`（`strcpy(buf, word)`・`strcmp`・`strlen`・const を指すポインタへの代入・キャスト。gcc の出力・gdb の状態と一致）と、全サンプル・全テストケース。

## 利用者に見える例（tests/adr-examples.test.js の ADR-027 例 1〜4）

```c
const int *p = &n;
int *q = p;          // 例 1：「p は const を指すポインタなので、const の付いていない int * に入れることはできません
                     //        （指す先を書き換えられてしまいます。const int * にします）」
const char *msg = "hello";
strcpy(msg, buf);    // 例 3：「msg は const を指すポインタなので、const の付いていない char * に渡すことはできません」
const int *r = p;
r = p + 1;           // 例 4：止めない（const を指すポインタへの代入）。printf・strlen・strcmp・sum(p, 2)・(int *)r も止めない
```

```cpp
void moveRight(Point *p);
void show(const Point *p) {
    moveRight(p);    // 例 2：invalid conversion from 'const Point*' to 'Point*' [-fpermissive]
}
```

例 1〜3 は、直す前のコードで失敗することを確かめた。例 4 は止めすぎないことの確かめで、直す前から通る（わざと壊す確認で、代入の左辺の const を見ないと例 4 が失敗することを確かめる。最初の例 4 には代入がなく、この壊し方を見逃したので足した）。

## 影響

- `check.js`（`convertible` の `toConst`、`initializer`・`knownConst`・`paramConst`・`CONST_PARAMS`、C の関数の宣言の引数を覚える）、`parse.js`（関数の戻り値の `retConst`）。画面は変えていない
- 前から正しく動いていたプログラムは変わらない（全サンプル・全テストケースで確かめた）
