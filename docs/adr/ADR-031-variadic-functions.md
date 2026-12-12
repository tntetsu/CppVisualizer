# ADR-031: C の可変長引数の関数（`...` と `<stdarg.h>`）を動かす

- ステータス: 採用（2026-12-12、田中さんが「XR-052 の ... を動かしてください」と決めた）
- 日付: 2026-12-12
- 元: 台帳 XR-052（C の `...`）。ADR-030 の決定 2（これまでは「まだ対応していません」と言っていた）

## 背景

C の可変長引数の関数（`int sum(int n, ...)`）は、ADR-030 で「まだ対応していません」と言うようにしていた（その前は「引数が多すぎます」と言っていた）。JS・Python・Go では可変長引数が動くので、そろえる（台帳 XR-052）。

可変長引数は、初学者が間違えやすい所でもある。本物の処理系では、次の誤りがどれも「たまたま動く」か、黙って変な値になる：

- 渡した数より多く `va_arg` で読む
- 渡した値と違う型で読む（`int` を渡して `long`・`double` で読む）
- `va_start` を忘れる、`va_end` を忘れる

## 決定

1. **C で、可変長引数の関数を書いて呼べるようにする**。`#include <stdarg.h>` の `va_list`・`va_start(ap, 名前)`・`va_arg(ap, 型)`・`va_end(ap)`・`va_copy(先, 元)` を使える。`...` に渡す値は、本物と同じく格上げする（`char`・`short` → `int`、`float` → `double`）
2. **画面での見せ方**：呼ばれた関数のフレームに、`...` という名前の箱を置き、渡された値を並べる。型の欄は、渡された値の型の並び（`int, double, char *`）。`va_list` の変数は、その箱の**次に読む要素を指すポインタ**として見せる（変数・式評価のビューは `&...[1]`、メモリのビューは矢印、配列のビューは `...` のマスの下の印）。`va_start` の前と `va_end` の後は、値を入れていない（`?`）
3. **未定義動作を止めて説明する**：
   - 渡した数より多く `va_arg` で読む → `out-of-bounds`
   - 渡した値の型と、`va_arg` に書いた型が合わない → `other`。合うとみなすのは、同じ型、符号だけが違う整数で値が両方に入るもの、`void *` と `char *` の組（C17 7.16.1.1）。`unsigned char` などで読んだときは、`int` を書くように添える
   - `va_start` の前・`va_end` の後の `va_arg`・`va_end`・`va_copy` → `uninit`
   - `va_end` をせずに関数から戻る、`va_end` をせずにもう一度 `va_start`・`va_copy` で上書き → `other`
4. **書き方の誤りは gcc と同じ文面で止める**：固定の引数の関数の中の `va_start`（エラー）、`va_start` の 2 つ目が最後の引数でない（gcc は警告）、`va_arg(ap, char)`・`short`・`float`（gcc は警告し、実行すると止める）、`va_list` への代入・`=` での初期化（エラー）、`int f(...)`（C17 では名前のある引数が要る。gcc は `-pedantic` で警告）、マクロの引数の数の誤り
5. **広げないもの**（「まだ対応していません」と言う）：
   - C++ の可変長引数の関数（`<cstdarg>` はまだ使えない）
   - `vprintf` など、`va_list` を受け取る標準の関数
   - `va_list` を受け取る・返す関数を自分で書くこと
   - `va_list` をローカル変数のほか（配列・ポインタ・構造体のフィールド・グローバル変数・`static` の変数）に使うこと
   - 構造体を `...` に渡すこと
   - `va_list` を `va_start` などに渡すほかに使うこと（`&ap`・`sizeof ap`）

## 利用者に見える例（tests/adr-examples.test.js の ADR-031 例 1〜6）

例 1：次のプログラムは、gcc と同じく `60` と書く。`double`・文字列（`char *`）・格上げした `char` と `float`・`va_copy`・関数へのポインタ越しの呼び出しも動く。

```c
int sum(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += va_arg(ap, int);
    }
    va_end(ap);
    return s;
}
// main で sum(3, 10, 20, 30)
```

例 2：例 1 を 1 行ずつ進めると、次のように表示される。
- `sum` に入ったところから、変数のビューに `... = {10, 20, 30}`（型の欄は `int, int, int`）が表示される
- `ap` は、宣言の後は `?`、`va_start` の後は `&...[0]`、`va_arg` のたびに `&...[1]`・`&...[2]`・`&...[3]`、`va_end` の後は `?`
- メモリのビューでは、`sum` のフレームの中に `...` の箱が描かれ、`ap` からは次に読むマスへ矢印が引かれる。配列のビューでは、`...` のマスの下に `ap` の印が表示される

例 3：未定義動作の説明：
- `f(1, 5)` で 2 回 `va_arg(ap, int)` → 「va_arg で 2 個目の値を読もうとしましたが、... に渡された値は 1 個です」（英語は `va_arg reads argument 2, but only 1 variadic argument was passed`）
- `f(1, 2.5)` を `va_arg(ap, int)` で読む → 「... の 1 個目に渡された値は double ですが、va_arg で int として読もうとしました」
- `va_arg(ap, unsigned char)` → 「unsigned char の値は ... に渡すと int になるので、va_arg には int を書きます」を添える
- `va_end` をせずに `return` → `function 'f' returns without va_end on 'ap'`（`return` の行）
- `va_start` の前の `va_arg` → `va_list 'ap' used without va_start`

例 4：書き方の誤りは gcc と同じ文面で止まる：`'va_start' used in function with fixed arguments`、`second parameter of 'va_start' not last named argument`、`'char' is promoted to 'int' when passed through '...'`、`assignment to expression with array type`、`ISO C requires a named argument before '...' before C2X`

例 5：「まだ対応していません」と表示されるもの：`vprintf(fmt, ap)`、`int first(va_list ap)`、構造体を `...` に渡すこと、C++ の `#include <cstdarg>`

例 6：インタープリター単体の JSON では、`...` は配列（`elemType` は `'...'`。要素の型は、宣言の型の表 `types` の `'...'` に `'int, int, int'`）、`ap` はその要素を指すポインタ（`to` は `'...'`）。`typeName(ap)` は `'va_list'`、`repr(ap)` は `'&...[0]'`

本物との比べ：
- `tests/cases/26_variadic.c`：gcc と出力、gdb と変数の状態の変化を比べる。`...` と `va_list` は比べない（gdb には `...` という変数がなく、`va_list` の中身は処理系の作り）
- `tests/stricter/va_*.c`・`variadic_no_named.c`：gcc の警告と、行・文面を比べる。`va_start`・`va_arg` の警告は、gcc が目的のファイルまで作るときだけ出すので、`<stdarg.h>` を読み込むものは `-c` で比べる
- `tests/compile-errors/va_*.c`：gcc のエラーと行・文面を比べる
- `tests/unsupported/`：`va_list_*.c`・`variadic_struct_arg.c`・`vprintf.c`
- 未定義動作：`tests/ub.test.js`（13 通り）

## 影響

- 変えたもの：
  - `src/engine/types.js`：`va_list` の型と `...` の要素の型
  - `src/engine/parse.js`：`<stdarg.h>` を使えるヘッダーにした。`va_arg(ap, 型)` を読む。C の `...` の関数の定義を通す。`int f(...)` を止める。lezer に渡すソースでは `va_arg` の型を同じ長さの名前に見せかける（lezer は呼び出しの引数に型を読めないため。式は元のソースから読み直す）
  - `src/engine/structure.js`：`va_list` と `va_arg` を知らせる
  - `src/engine/check.js`：上の検査
  - `src/engine/interpreter.js`：`...` の箱と、`va_*` の動き
  - `src/lib/to-json.js`：`typeName` が `va_list` を返す
- 比べる道具：`tests/tools/gcc-oracle.js` の `gccWarnings` に、目的のファイルまで作る形を足した。gdb との比較の両側で、`...` と `va_list` を外した
- 画面の部品（JSVisualizer）は変えていない。`...` は配列の箱、`va_list` はポインタなので、今の画面のまま表示される。サンプルは足していないので、test:dom の表示は変わらない
- インタープリター単体：`<stdarg.h>` が使えるヘッダーになった（C17 の 29 個のうち 10 個）。Known Limitations の「可変長引数の関数」の行を、「まだ」のもの（C++・`vprintf`・`va_list` の引数）に書き換えた。0.1.2 として出す（田中さんが「push して 0.1.2 も出してください」と決めた）
- ADR-030 の決定 2 のうち、C の `...` は、この ADR で置き換えた（C++ は ADR-030 のまま）

## 追記（2026-12-12）：C++ の可変長引数は ADR-032 で動くようにした

決定 5 の「C++ の可変長引数の関数」は、[ADR-032](ADR-032-cpp-variadic-functions.md) で動くようにした（ふつうの関数だけ。メンバー関数・ラムダ式・関数テンプレートの `...` はまだ）。例 5 の C++ の `#include <cstdarg>` のテストは、ラムダ式の `...`（`a variadic lambda is not supported yet`）で確かめる。
