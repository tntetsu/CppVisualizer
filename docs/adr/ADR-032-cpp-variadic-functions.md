# ADR-032: C++ の可変長引数の関数（`...` と `<cstdarg>`）を動かす

- ステータス: 採用（2026-12-12、田中さんが「C++ の可変長引数も動かしてください」と決めた）
- 日付: 2026-12-12
- 元: 台帳 XR-052（C の `...`）。ADR-031（C の可変長引数）。ADR-030 の決定 2（C++ ではこれまで「まだ対応していません」と言っていた）

## 背景

ADR-031 で、C の可変長引数の関数（`int sum(int n, ...)` と `<stdarg.h>`）が動くようにした。C++ では、関数の定義に `...` を書くと「まだ対応していません」と言っていた（`<cstdarg>` も使えなかった）。

C++ の授業では、可変長引数より可変個のテンプレート（`template <typename... T>`）が使われることが多い。それでも、C から来た書き方（`printf` のような関数を自分で書く）を C++ 版でも動かせると、C 版と C++ 版で同じ題材を使える。仕組みは ADR-031 と同じものを使い、C++ に固有の所だけを決める。

## 決定

1. **C++ でも、ふつうの関数（メンバー関数でない関数）に `...` を書いて呼べるようにする**。`#include <cstdarg>`（`<stdarg.h>` も）の `va_list`・`std::va_list`・`va_start`・`va_arg`・`va_end`・`va_copy` を使える。画面での見せ方・未定義動作の止め方は ADR-031 と同じ
2. **C++ に固有の決まり**：
   - `int f(...)`（名前のある引数がない）は、C++ では正しいので書ける
   - `bool` は `int` に格上げして渡す。参照の変数は、指している値を渡す
   - `nullptr` は `void *` として渡す（C++ の決まり。文字列の並びの終わりの印に使える）。`va_arg(ap, int *)` で読むと、型が合わない未定義動作として止める（`void *` と `char *` の組は ADR-031 のとおり読める）
3. **書き方の誤りは g++ と同じ文面で止める**：`va_list` への代入は `invalid array assignment`、`=` での初期化は `array must be initialized with a brace-enclosed initializer`、`va_start`・`va_end` に `va_list` でないものを渡すと `invalid conversion from 'int' to '__va_list_tag*' [-fpermissive]`・`cannot convert 'int*' to '__va_list_tag*'`（C では gcc は警告だけで通すが、C++ では g++ のエラー）。そのほか（`va_arg(ap, char)` の格上げ・固定の引数の関数の `va_start`・最後の引数でない `va_start`）は C と同じ文面
4. **広げないもの**（「まだ対応していません」と言う）：
   - `string`・`vector`・`map`・クラスのオブジェクト・ラムダ式の値を `...` に渡すこと（g++ は警告なしで通すが、`va_arg` で読める型が決まらない）
   - メンバー関数・ラムダ式・関数テンプレートに `...` を書くこと
   - 可変長引数の関数と同じ名前の関数を並べること（多重定義。どれを呼ぶかの決まりが込み入る）
   - ADR-031 の決定 5 のうち C++ にも当てはまるもの（`vprintf`・`va_list` を受け取る関数など）

## 利用者に見える例（tests/adr-examples.test.js の ADR-032 例 1〜5）

例 1：次のプログラムは、g++ と同じく `60` と書く。

```cpp
#include <iostream>
#include <cstdarg>
using namespace std;
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += va_arg(ap, int);
    }
    va_end(ap);
    return s;
}
int main() {
    int total = f(3, 10, 20, 30);
    cout << total << endl;
    return 0;
}
```

`f("a", "b", "c", nullptr)` のように `nullptr` で終わる文字列の並び、`std::va_list`、`float` の格上げ、`bool`・`char`・参照の変数を渡すこと、`int any(...)` も動く。

例 2：例 1 を 1 行ずつ進めると、C と同じく、`f` のフレームに `... = {10, 20, 30}`（型の欄は `int, int, int`）が表示され、`ap` は次に読む要素を指す（`&...[1]` など）。

例 3：
- `f(1, 5)` で 2 回 `va_arg(ap, int)` → 「va_arg で 2 個目の値を読もうとしましたが、... に渡された値は 1 個です」（C と同じ）
- `f(1, nullptr)` を `va_arg(ap, int *)` で読む → 「... の 1 個目に渡された値は void * ですが、va_arg で int * として読もうとしました」
- `bp = ap;` → `invalid array assignment`、`va_list bp = ap;` → `array must be initialized with a brace-enclosed initializer`、`va_start(x, n)`（`x` は `int`）→ `invalid conversion from 'int' to '__va_list_tag*' [-fpermissive]`、`va_arg(ap, char)` → `'char' is promoted to 'int' when passed through '...'`

例 4：「まだ対応していません」と表示されるもの：`string` を `...` に渡す、関数テンプレートの `...`、`int f(int n, ...)` と `int f(int a, int b)` を並べる。メンバー関数・ラムダ式の `...` は ADR-030 例 2・ADR-031 例 5 のテスト

例 5：インタープリター単体の `cpp-interpreter` でも、`...` は配列、`ap` は `typeName` が `'va_list'` のポインタ

本物との比べ：
- `tests/cpp-cases/39_variadic.cpp`：g++ と出力、gdb と変数の状態の変化を比べる（`...` と `va_list` は比べない。ADR-031 と同じ）
- `tests/cpp-compile-errors/va_*.cpp`：g++ のエラーと行・文面を比べる
- `tests/stricter/va_*_cpp.cpp`：g++ の警告と行・文面を比べる（`tests/stricter/`・`tests/unsupported/` に `.cpp` を置けるようにした）
- `tests/unsupported/variadic_*.cpp`：上の決定 4

## 影響

- 変えたもの：
  - `src/engine/parse.js`：`<cstdarg>`・`<stdarg.h>` を C++ で使えるヘッダーにした。`va_arg(ap, 型)` と、lezer に渡すソースの見せかけ（ADR-031）を C++ でも使う。`std::va_list` を読む。C++ の `...` の関数の定義を通す（`(...)` だけのものも）。メンバー関数・ラムダ式・関数テンプレートの `...` は「まだ」
  - `src/engine/check.js`：`va_*` の検査を C++ でも使う。g++ の文面。`...` に渡せる値（数・ポインタ）。可変長引数の関数の多重定義は「まだ」
  - `src/engine/interpreter.js`：`nullptr` を `void *` として `...` の箱に入れる
- 比べる道具：`tests/tools/gcc-oracle.js` の `gccWarnings` に g++ で比べる形を足した。`tests/check.test.js` が `tests/stricter/`・`tests/unsupported/` の `.cpp` を g++ と比べる
- 画面の部品（JSVisualizer）は変えていない。サンプルは足していないので、test:dom の表示は変わらない
- インタープリター単体：C++ のヘッダーに `<cstdarg>` が増えた。Known Limitations の「可変長引数の関数」の行を、C++ でまだのもの（メンバー関数・ラムダ式・関数テンプレートの `...`、`string` などを `...` に渡す、多重定義）に書き換えた。0.1.3 として出す（田中さんが「push して 0.1.3 も出してください」と決めた）
- ADR-030 の決定 2 のうち、C++ のふつうの関数の `...` は、この ADR で置き換えた（可変個のテンプレートは ADR-030 のまま）
