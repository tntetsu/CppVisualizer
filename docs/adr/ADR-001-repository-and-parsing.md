# ADR-001: リポジトリ構成とパーサーの使い方 — 文は `@lezer/cpp`、式は自前で読み直す

- ステータス: 採用（Phase 0）
- 日付: 2026-11-26

## 背景

CppVisualizer は、JS・Python・Java に続く 4 つ目の言語（C と C++）。JavaVisualizer と同じく、トレース（実行状態の配列）より上の層を共通にする（[multilang-plan.md](../../../PyVisualizer/docs/multilang-plan.md)）。パーサーは `@lezer/cpp` 1.1.6 を使う計画だった（[development-plan.md](../development-plan.md) 3.2 節）。

Phase 0 で `@lezer/cpp` の木を調べたところ、**文・宣言・関数の形は正しく読めるが、式の木は C の演算子の優先順位と合わない所がある**と分かった（[phase0-report.md](../phase0-report.md) 4 節）。

| 書いたもの | C の意味 | `@lezer/cpp` の木 |
|---|---|---|
| `*p = 1` | `(*p) = 1` | `*(p = 1)` |
| `(double)a / b` | `((double)a) / b` | `(double)(a / b)` |
| `x = a ? 1 : 2` | `x = (a ? 1 : 2)` | `(x = a) ? 1 : 2` |
| `sizeof a / sizeof a[0]` | `(sizeof a) / (sizeof a[0])` | `sizeof(a / sizeof a[0])` |
| `-x++` | `-(x++)` | `(-x)++` |
| `~x` | ビットの反転 | 読めない（C++ のデストラクタの名前と読む） |
| `x + 1 = 5;`（意味の誤り） | 「左辺に書けない」コンパイルエラー | 構文エラーにして文を 2 つに割る |

どれも入門のプログラムに普通に出てくる式で、木をそのまま使うと結果が誤る。

## 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-001 例 1〜3）と `tests/parse.test.js`（式の優先順位 16 種）。

```c
int x = 0;
int *p = &x;
*p = 1;               // x が 1 になる
printf("%.1f\n", (double)7 / 2);      // 3.5
int arr[5];
printf("%zu\n", sizeof arr / sizeof arr[0]);   // 5
int new = 2, class = 3;               // C では new・class を変数名にできる
```

## 決定

### リポジトリ構成（JavaVisualizer と同じ形）

| 置き場所 | 中身 |
|---|---|
| このリポジトリ | C/C++ のエンジン（`src/engine/`）、言語プロファイル（`src/lang/c.js`。C++ は Phase 5）、入口（`src/app-c.js`・`src/register-c.js`）、サンプル（`samples/c/`）、ビルド（`scripts/build.mjs` → `web/c/`）、テスト |
| JSInterpreter（作業ブランチ `feature/interp-core`） | 共通コア `js-interpreter/core` |
| JSVisualizer（作業ブランチ `feature/multilang`） | 画面（12 種類のビュー）と言語プロファイルの仕組み |

- 手元の開発は兄弟ディレクトリの worktree を `file:` で参照する。確認用のサーバーのポートは 8125、スクリーンショットの撮影は 8128、画面の回帰テストは 8129・8130
- 評価器は 1 つにし、C と C++ は言語プロファイルと `parse(source, { lang })` で切り替える

### パーサー

1. **文・宣言・関数・構造体・`typedef`・`enum` は `@lezer/cpp` の木から作る**（`src/engine/parse.js` の `Converter`）
2. **式は、木の範囲（どこからどこまでが式か）だけを使い、自前の字句解析（`lexer.js`）と優先順位の解析器（`ExprParser`）で読み直す**。キャスト・`sizeof(型)` の判定に要る `typedef` の名前は、上から順に読みながら覚える
3. **C で C++ だけのキーワード（`new`・`class`・`this` など）を変数名にしたプログラム**は、`@lezer/cpp` に渡す前に、同じ長さの名前（`___`）に置き換える。位置が変わらないので、木の位置で**元のソース**を切り出せば元の名前が読める（式は元のソースから読み直す）
4. **`@lezer/cpp` が誤りとした文**は、自前の解析器で読み直す。式の文として正しく読めれば（`x + 1 = 5;`）、その文を中身のない文に見せかけて `@lezer/cpp` で読み直し、意味の誤りは静的な検査に任せる。自前の解析器が誤りを見つけたら、その説明（gcc と同じ文面）を使う。どちらでもなければ、誤りの位置と前後の字句から説明を選ぶ
5. **前処理**：`#include <…>` は対応するヘッダー（`stdio.h`・`stdlib.h`・`string.h`・`stdbool.h`・`math.h`・`limits.h`・`ctype.h`・`time.h`・`stddef.h`）を覚えるだけ。`#define` は字句の置き換え（引数のあるマクロも）。ヘッダーの定めるマクロ（`NULL`・`true`・`INT_MAX` など）は、そのヘッダーを `#include` したときに定義する。`#ifdef` などほかの指令・自分のヘッダー（`#include "…"`）・関数の中の `#define` は「まだ対応していません」

### 本物の処理系

- 比べる相手は `gcc -std=c17 -O0 -g`（Ubuntu 24.04 の gcc 13.3）。変数の状態の比較では `-ftrivial-auto-var-init=pattern` を足す（ADR-002）
- 構文エラー・コンパイルエラーの英語の文面は、gcc の最初のエラーの文面にそろえる。gcc の書き方（記号は `';' token`、名前は `'x'`、数・文字列は `numeric constant`・`string constant`、「`;` がない」は前の字句の直後で知らせる）もそろえる。gcc の「`; did you mean 'int'?`」は綴りから推測した候補なので比べない

## 理由

- 式を読み直す部分は約 300 行で済み、木を後から組み替える（優先順位の誤りを直す）よりずっと単純で確実
- 文の形は `@lezer/cpp` で正しく読め、C++（Phase 5）のクラス・テンプレートの読み方も `@lezer/cpp` に任せられる。パーサーを全部自前にする理由はない
- 式を自前で読むので、式の誤りの説明（gcc の文面）も自前で作りやすい

## 影響

- C++（Phase 5）の式（`std::cout << x`・`a::b`・`new`・ラムダ式・テンプレートの引数）は、`ExprParser` に足す
- エディタの色分けは `@codemirror/lang-cpp`（`@lezer/cpp`）のまま。式の木の誤りは色分けには影響しない

## 追記（2026-11-27、Phase 2）：構文エラーを、文の形から gcc と同じ順で知らせる

Phase 0 では、`@lezer/cpp` が誤りとした所の前後の字句から説明を選んでいた。`for (i = 0; i < 3; i++ {`・`if x > 0)`・`case 1` の `:` の忘れ・余分な `}` などは、誤りのノードの位置が gcc の知らせる所とずれ、「ここで文法の誤りがあります」という一般的な説明になっていた。さらに、`for`・`if` の中の誤りでは、関数の先頭の**正しい**宣言（`int i = 0, x = 1;`）を誤りとして知らせていた（誤りを含む文を探して、関数の定義まで上がっていた）。

### 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-001 例 4〜6）・`tests/compile-errors/`（gcc と比べる。この追記で 37 種を足した）・`tests/structure.test.js`。

```c
int i = 0, x = 1;            // 正しい宣言。後ろの誤りのせいで、ここを誤りとしない
for (i = 0; i < 3; i++ {     // 「構文エラー（5行目）: 「)」が必要です（for のかっこが閉じていません）」
if x > 0) {                  // 「if のあとには「(」が必要です（if (条件) の形にします）」
switch (x) {
case 1                       // 「case の値のあとに「:」が必要です」（gcc と同じく、次の行の break の位置で知らせる）
    break;
```

### 決定

- `@lezer/cpp` が誤りを見つけたら、まず**関数の本体の文の形を、先頭から gcc の構文解析と同じ形で読む**（`src/engine/structure.js`）。`{ 文… }`・`if (式) 文 [else 文]`・`while`・`do … while (式);`・`for (…; …; …)`・`switch`・`case 式:`・`default:`・`break;`・`return [式];`・`goto 名前;`・`名前: 文`・宣言・`式;`。式は `ExprParser` で読む。最初に形の合わない所を、gcc と同じ文面で知らせる
- 知らせる位置は gcc と同じ：「`;`・`)`・`]` が必要」は前の字句の直後（前の行）、それ以外（`while`・`case` の `:`・宣言の終わり）は次の字句の位置。`if` の本体の `{ }` の中の `else` は「`}` が必要」、それ以外の `else` は「`if` がない」（gcc と同じ区別）
- 分からない形（関数へのポインタの宣言など）に出会ったら何も言わず、これまでの読み方（誤りの文を読み直す・前後の字句から選ぶ）に任せる
- `08` のような 8 進数の誤りは `invalid digit "8" in octal constant`

### 理由

- gcc は文を先頭から順に読み、最初に期待と違う字句で知らせる。同じ順で読めば、文面と行が自然にそろう。`@lezer/cpp` は誤りから立ち直るために木を組み替えるので、誤りのノードの位置からは gcc の知らせる所が分からない
- この読み方は `@lezer/cpp` が誤りを見つけたときにしか使わないので、正しいプログラムの読み方は変わらない。正しいプログラムを誤りとしないことは、全サンプル・全比較ケースを直接読ませて確かめる（`tests/structure.test.js`）

### 影響

- gcc が意味の誤りとして先に知らせるもの（`if (x > 0) then {` の `'then' undeclared`、`int b[3] = 1, 2, 3};` の `invalid initializer`）は、エンジンは構文の誤り（「;」がない）として知らせ、gcc と文面が違う
- C++（Phase 5）では、この読み方を使わない（クラス・テンプレートの形を読まないため）
