# ADR-004: 未定義動作の検出と、静的な検査の範囲（Phase 0 の時点）

- ステータス: 採用（Phase 0）。gcc より厳しくする範囲（警告だけのものをどこまで止めるか）は Phase 2 で決め、追記する
- 日付: 2026-11-26

## 背景

C の処理系は、誤ったプログラムも通すことが多い。範囲の外の添字・解放後の使用などの**未定義動作**は、本物では結果が決まらない（たまたま動く・別の変数が壊れる・落ちる）。初学者にとっていちばん分かりにくい所なので、**まねずに見つけて説明する**（CLAUDE.md）。また、gcc が警告だけで通すもの（`#include` のない `printf`・`void` の関数の `return 1;`）をどう扱うかも決める必要がある（[development-plan.md](../development-plan.md) 8 節の 3・4）。

## 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-004 例 1〜4）・`tests/ub.test.js`（未定義動作など 33 件）・`tests/compile-errors.test.js`（gcc と比べる 34 種）・`tests/check.test.js`。

```c
int a[3] = {1, 2, 3};
printf("start\n");
a[3] = 4;     // 「実行時エラー（7行目）: 配列 a の範囲の外（添字 3）を書き込もうとしました。添字は 0 から 2 までです」
              // それまでの出力（start）と、止まる直前までのステップ実行は残る
int x = 2147483647;
x = x + 1;    // 「int の計算があふれました（2147483647 + 1 は int の範囲 … に入りません）」
```

## 決定

### 未定義動作：見つけて、その行で止まる

| 種類（`kind`） | 例 | 英語の文面（寄せた先） |
|---|---|---|
| `out-of-bounds` | 配列・`malloc` の領域の範囲の外、`\0` のない文字列の `%s` | UBSan：`index 3 out of bounds for type 'int [3]'` |
| `use-after-free` | `free` したあとの読み書き | ASan：`heap-use-after-free` |
| `double-free` | 同じ領域の 2 回の `free` | ASan：`attempting double-free` |
| `bad-free` | `malloc` していないもの・領域の途中の `free` | ASan：`attempting free on address which was not malloc()-ed` |
| `uninit` | 値を入れていない変数・要素・ポインタを読む | MSan に寄せた `use of uninitialized value 'y'` |
| `null` | NULL の参照・NULL に数を足す | ASan：`SEGV on unknown address 0x000000000000` |
| `dangling` | 終わった関数・ブロックの変数をポインタで使う | ASan：`stack-use-after-return` |
| `overflow` | 符号付きの整数のあふれ・シフトの幅・入りきらない小数の変換 | UBSan：`signed integer overflow: … cannot be represented in type 'int'` |
| `div-zero` | 整数の 0 での割り算（本物は異常終了） | UBSan：`division by zero` |
| `stack-overflow` | 止まらない再帰 | `stack overflow` |
| `other` | 文字列リテラルの書き換え、値を返さずに終わった関数の値を使う、まだ対応していない型の違うポインタの読み書き | |

- `free` し忘れた領域は、プログラムの終わりに一覧にする（`runC` の `leaks`。画面での知らせ方は Phase 2〜3）
- 符号なしの整数は折り返す（未定義動作ではない）。符号付きの整数を狭い型に変換するとき（`char c = 200`）も、gcc と同じく折り返す（処理系定義）
- 未定義動作のプログラムは、本物との比較のテストに入れない。見つけて止まること（種類・行・それまでの出力）をテストする

### 静的な検査（Phase 0 の時点）

- 式に型を付けながら、gcc もエラーにする典型的な誤りを、**gcc と同じ行・同じ文面**で見つける：宣言していない名前・関数の引数の数・代入できない左辺・配列への代入・構造体でないものの `.`（ポインタなら `'p' is a pointer; did you mean to use '->'?`）・ないフィールド・ポインタでないものの `*`・`[]`・型の合わない代入・型の語の組み合わせ・知らない型の名前。構文エラーと合わせて 34 種を gcc と比べている
- **gcc が警告だけで通すが、エンジンは止めるもの**（Phase 2 で範囲を決めるまで、`tests/stricter/` と `tests/check.test.js` で動きを固定する）：`#include` のない標準ライブラリの関数・`void` の関数の `return 1;`・知らないエスケープ（`"\q"`）・初期化子が多すぎる・関数の外の `x = 3;`・引数の名前のない関数の定義・`switch` の最初の `case` より前の文・`#ifdef`・関数の中の `#define`・可変長の配列（`int a[n]`）
- ポインタの型が合わない代入（`int *p = &c;`、`c` は `char`）は、gcc と同じく通す（警告の扱いは Phase 2）

## 理由

- 未定義動作をまねると、本物と違う「たまたまの結果」を見せることになり、教育的に誤解を生む。止めて説明すれば、何が誤りかがその場で分かる
- オブジェクト単位のメモリ（ADR-002）なので、範囲の外・解放後・スコープの外は、ポインタが指す場所を探すときに必ず分かる（取りこぼしがない）

## 影響

- 英語の文面は、gcc にないもの（未定義動作）は ASan・UBSan の文面に寄せた。画面の英語表示でどう見せるか（`Runtime error (line 7): …`）は Phase 3 で整える
- 構文エラーの説明のうち、分類できないもの（`for (…; i++ {` など）は、位置と前後の字句から作る一般的な説明になり、gcc の文面と違う。Phase 2 でよくある誤りを足して gcc に合わせる
