# ADR-041: size_t・<stdint.h> の型など、標準のヘッダーが定める型の名前を使えるようにする

- ステータス: 採用（2026-12-14、田中さん「size_t の件を先に直してください」）
- 日付: 2026-12-14
- 元: ADR-040 の作業の途中で見つけた制限（`size_t` を型の名前として書けない）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

`size_t` は、配列の長さ・`strlen`・`sizeof`・`v.size()` の値を入れる型で、`for (size_t i = 0; i < v.size(); i++)` は C でも C++ でもよく書く。エンジンは `size_t n = 3;` を、`<stdio.h>` を含めても「two or more data types in declaration specifiers」の構文エラーにしていた。

原因：パーサー `@lezer/cpp` は `size_t`・`int32_t`・`uint8_t` などを、`int` と同じ組み込みの型の語と読む。エンジンはその語を `int`・`char` と同じに扱い、知らない語なので「型の語が 2 つ」と言っていた。本物では、これらは標準のヘッダーが `typedef` で定める名前で、ヘッダーを含めないと使えない。

同じ仕組みの型の名前に、`<stdint.h>` の固定幅の整数（`int32_t`・`uint8_t`・`int64_t` など。ビット演算・ハッシュ・競技プログラミングでよく使う）と `ptrdiff_t` がある。`<stdint.h>`・`<cstdint>` は「まだ対応していません」だった。

## 決定

1. **`size_t`・`ptrdiff_t` と `<stdint.h>` の型（28 個）を、ヘッダーが定める `typedef` の名前として扱う**（`src/engine/std-typedefs.js`）。型は x86-64 の gcc・glibc と同じ：`size_t` は `unsigned long`、`ptrdiff_t`・`int64_t`・`intptr_t`・`intmax_t` は `long`、`int8_t` は `signed char`、`uint8_t` は `unsigned char`、`int16_t` は `short`、`int32_t` は `int`、`int_fast16_t`・`int_fast32_t` は `long`（glibc）。`unsigned` の側も同じ
2. **どのヘッダーでどの名前が使えるかは、gcc 13（`-std=c17`）・g++ 13（`-std=c++17`）と同じにする**（表は本物で調べたもの。`tests/std-typedefs.test.js` が、対応しているヘッダーのすべてについて本物と比べる）
   - C：`size_t` は `<stdio.h>`・`<stdlib.h>`・`<string.h>`・`<stddef.h>`・`<time.h>`、`ptrdiff_t` は `<stddef.h>`、固定幅の整数は `<stdint.h>`
   - C++：ヘッダーが別のヘッダーを含むので、本物と同じく `<iostream>`・`<string>`・`<vector>` などだけで `size_t` が使え、`<iostream>`・`<string>`・`<algorithm>` などだけで `int8_t`〜`int64_t`（符号付きの 4 つ）が使える。`std::size_t`・`std::ptrdiff_t` は C++ の名前のヘッダーならどれでも使え、`std::int32_t` などは `<cstdint>` だけ。`<utility>`・`<climits>` だけでは `size_t` は使えない
   - ヘッダーが足りないときは本物と同じ誤り：C は `unknown type name 'size_t'`、C++ の `std::int32_t` は `'int32_t' is not a member of 'std'`。日本語の説明には、含めるヘッダーを書く
3. **`<stdint.h>`（C++ は `<cstdint>` も）のヘッダーを使えるようにする**。マクロは glibc と同じ値・型の `INT8_MIN`〜`INT64_MAX`・`UINT8_MAX`〜`UINT64_MAX`、`INT_LEAST…`・`INT_FAST…`、`INTPTR_MIN`・`INTPTR_MAX`・`UINTPTR_MAX`・`INTMAX_…`・`PTRDIFF_MIN`・`PTRDIFF_MAX`・`SIZE_MAX`。`INT64_C(…)` などの関数形式のマクロはまだ
4. **変数のビューの型の欄は、元の型を書く**（`size_t n` は `unsigned long`）。自分で書いた `typedef` の名前と同じ扱い（エンジンは `typedef` の名前を型に残さない）。gdb は `size_t` と書くが、値は同じ
5. **C++ の `string::npos`・`std::string::npos` も使えるようにする**（`find` の結果と比べる、`size_t` と一緒によく書く書き方。前は誤った構文エラー「expected ')' before '::' token」だった）。値は `size_t` の最大の値
6. **広げないもの**：`ssize_t`（POSIX のもので、`-std=c17` の gcc では使えない。本物と同じ `unknown type name`）、`char16_t`・`char32_t`、`<inttypes.h>`（`PRId64` など）、`size_t` などの名前を自分で `typedef` し直すこと（`@lezer/cpp` が組み込みの型の語と読むので、構文エラーになる）

## 利用者に見える例（tests/adr-examples.test.js の ADR-041 例 1〜3）

例 1：次の C のプログラムは、gcc と同じく `3 5` と書く。変数のビューで、`n` の型は `unsigned long`。

```c
#include <stdio.h>
#include <string.h>
int main(void) {
    const char *s = "banana";
    size_t n = 0;
    for (size_t i = 0; i < strlen(s); i++) {
        if (s[i] == 'a') {
            n++;
        }
    }
    printf("%zu %zu\n", n, sizeof(n) - 3);
    return 0;
}
```

例 2：次の C++ のプログラムは、g++ と同じく `9223372036854775807 44 1` と書く（`<iostream>` だけで `int64_t`・`size_t` が使える。`uint8_t` の `200 + 100` は 256 で割った余りの 44）。

```cpp
#include <iostream>
#include <string>
#include <cstdint>
using namespace std;
int main() {
    int64_t big = INT64_MAX;
    uint8_t b = 200;
    b += 100;
    string s = "kiwi";
    size_t pos = s.find('z');
    cout << big << " " << static_cast<int>(b) << " " << (pos == string::npos) << endl;
    return 0;
}
```

例 3：ヘッダーが足りないときは、本物と同じ文面で止める。`<math.h>` だけの C の `size_t n = 1;` は `unknown type name 'size_t'`（日本語は「`<stddef.h>` を #include します」と説明する）。`<iostream>` だけの C++ の `std::int32_t x = 1;` は `'int32_t' is not a member of 'std'`。

## テスト

- `tests/std-typedefs.test.js`：対応しているヘッダー（C 11 個・C++ 36 個）のそれぞれで、使える名前（C++ は `::` と `std::` の両方）を本物と比べる。型の大きさと符号（`sizeof` と `-1` を入れた値）を本物と比べる
- `tests/cases/27_size_t.c`・`tests/cpp-cases/50_size_t.cpp`：出力と gdb の変数の状態の列を本物と比べる
- `tests/compile-errors/size_t_no_header.c`・`tests/cpp-compile-errors/std_int32_no_cstdint.cpp`：誤りの行・列・文面を本物と比べる
- わざと壊す確認（mutation）：表の 1 行を落とす・型を変える・`std::` の表を落とす・`npos` の値を変える

## 結果

- C でも C++ でも、`size_t`・`int64_t` などを使った定番の書き方が、本物と同じに動く
- C の標準ヘッダーは 29 個のうち 11 個が使える（`stdint.h` を足した）
