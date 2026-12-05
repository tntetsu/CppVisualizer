# ADR-026: const へのポインタの指す先を書き換えることを止める

- ステータス: 採用（2026-12-05、田中さんが「const へのポインタの指す先から」を選んだ）
- 日付: 2026-12-05
- 元: ADR-024・ADR-025 の「まだ確かめないもの」

## 背景

ADR-024・025 で、const の変数・オブジェクトの書き換えを止めた。しかし、const へのポインタ（`const int *p`・`const struct Point *p`・`const char *s`）を通した書き換えは、gcc・g++ がコンパイルエラーにするのに、エンジンは書き換えて動いた。ポインタそのものが const のもの（`int *const p`）への代入も通していた：

| 書き方 | gcc のエラー（g++ の違い） | 直す前のエンジン |
|---|---|---|
| `void reset(const int *p) { *p = 0; }` | `assignment of read-only location '*p'`（g++ は `'* p'`） | 書き換えた |
| `const int *a` の `a[i] = 0;` | `assignment of read-only location '*(a + (sizetype)((long unsigned int)i * 4))'` | 書き換えた |
| `const struct Point *p` の `p->x += 1;`・`(*p).x = 1;` | `assignment of member 'x' in read-only object`（g++ は `'Point::x'`） | 書き換えた |
| `const char *s = "hello";` の `s[0] = 'H';` | `assignment of read-only location '*s'` | 実行時エラー（文字列リテラルの書き換え） |
| `struct Item { const char *name; }` の `it.name[0] = 'P';` | `assignment of read-only location '*it.name'` | 実行時エラー |
| `const Counter *c` の `c->add()`（const でないメンバー関数） | `passing 'const Counter' as 'this' argument discards qualifiers [-fpermissive]` | 呼んだ |
| `int &r = *p;`（p が const へのポインタ） | `binding reference of type 'int&' to 'const int' discards qualifiers` | 結び付けた |
| `int *const p` の `p = &b;` | `assignment of read-only variable 'p'` | 書き換えた |

## 決定

1. ポインタの式の「指す先が const か」を、宣言の `const` の印からたどって決める（`check.js` の `constBase`・`pointeeConst`）。たどるもの：変数・引数（`const int *p`・`const char *names[2]`）、フィールド（`const char *name`。`parse.js`・`types.js` でフィールドに const の印）、そこから `*`・`[ ]`・`+`・`-`・`++` で作った式、`&`（const の変数のアドレス）。`const` はいちばん奥の型に付く（`const int **pp` の `*pp` は書き換えられ、`**pp` は書き換えられない）
2. 型そのものには印を足さない（ポインタの型は共有していて、画面の型の表示にも出るため）。キャストした式（`(int *)p`）の先は const としない（gcc・g++ と同じく通す）
3. 指す先が const なら、`*p`・`p[i]`・`p->x`・`(*p).x` への代入・`++`・`--`、`p->f()`（const でないメンバー関数）、const でない参照への結び付け、`cin >> *p` を止める（ADR-024・025 の `readOnly` に足した）
4. `int *const p`（`*` の後ろの `const`）は、ポインタそのものが const の変数・引数（`parse.js` の `selfConst`）。`*p` は書き換えられる
5. 場所の書き方は gcc・g++ に合わせる：`p[0]` は `*p`（g++ は `* p`）、`p[2]` は `*(p + 8)`（バイトの数）、`p[i]` は `*(a + (sizetype)((long unsigned int)i * 4))`、`p[i + 1]` は `*(p + ((sizetype)i + 1) * 4)`、`const int *const p` の `*p` は `*(const int *)p`。これ以外の添字の式は、gcc の書き方に合わせていない（止めることは同じ）
6. まだ確かめないもの：`const int *` を `int *` に入れること（gcc は警告、g++ はエラー。次の候補）、`const` を返す関数の戻り値の先、`const string *`・`const vector<int> *` を通したメソッドの呼び出し

確かめ方：`tests/compile-errors/const_pointer_*.c` の 9 本、`tests/cpp-compile-errors/const_pointer_*.cpp` の 5 本を gcc・g++ の最初のエラーと比べる。止めすぎないことは `tests/cases/25_const_pointers.c`（const へのポインタで読む・ポインタを進める・付け替える、`int *const` の指す先を書き換える。gcc の出力・gdb の状態と一致）。

## 利用者に見える例（tests/adr-examples.test.js の ADR-026 例 1〜4）

```c
void reset(const int *p) {
    *p = 0;            // 例 1：「*p は const を指すポインタの先なので、代入することはできません」（assignment of read-only location '*p'）
}
void moveRight(const struct Point *p) {
    p->x += 1;         // 例 2：「p->x は const のオブジェクトのフィールドなので、代入することはできません」
}
const char *s = "abc";
s++;                   // 例 4：止めない（const は指す先。ポインタは進められる）
int *const q = &a;
*q = 7;                // 例 4：止めない。q = &b; は「q は const の変数なので、代入することはできません」
```

```cpp
void show(const Counter *c) {
    c->add();          // 例 3：「c は const のオブジェクトを指すポインタなので、中身を書き換える add() は使えません」
}
```

4 つとも、直す前のコードで失敗することを確かめた。

## 影響

- `check.js`（`readOnly`・`constBase`・`pointeeConst`・`derefText`・`gccText`・`methodCall`・`discardsError`）、`parse.js`（`int *const p`、フィールドの const）、`types.js`（フィールドの const の印）。画面は変えていない
- 前から正しく動いていたプログラムは変わらない（gcc・g++ がエラーにするものだけを止める）
