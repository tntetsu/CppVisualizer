# ADR-009: C++ を、C と同じ評価器に足す（Phase 5）

- ステータス: 採用（Phase 5a から。段階ごとに追記する）
- 日付: 2026-11-30

## 背景

Phase 5 で C++ の入門（参照・クラス・`new`/`delete`・`std::string`・`std::vector`・`std::map`・`cout`/`cin`・多重定義・例外・RAII）を足す。
開発計画書 1 節で「評価器は 1 つで、言語プロファイル（C・C++）で切り替える（`gcc` と `g++` の関係と同じ）」と決めてある。
Phase 5 の前の確認（2026-11-30）で、`@lezer/cpp` は C++ の入門の構文（`using namespace std;`、参照の宣言、`std::string`、`new`/`delete[]`、
`cout <<`・`cin >>`、範囲 `for`、多重定義）を誤りなしで読んだ。

Phase 5 は 4 段に分ける：5a（土台：言語の切り替え・`cout`/`cin`・参照・`std::string`・多重定義・`new`/`delete`・範囲 `for`）、
5b（クラス・コンストラクタとデストラクタ）、5c（`std::vector`・`std::map`・例外）、5d（サンプル・マニュアル・公開）。

## 決定

- **言語の切り替え**：`parse`・`check`・実行に `lang: 'cpp'` を渡す（ランタイムの `rt.lang`）。C の振る舞いは変えない。C++ だけのもの：
  キーワード（`bool`・`true`・`false`・`nullptr` を言語の語として）、`using namespace std;` と `std::` の付いた名前、入出力のストリーム、
  参照、多重定義、`new`/`delete`、`std::string`、範囲 `for`、`auto`
- **本物との比較**：`g++ -std=c++17 -O0 -g -w`。テストのケースは `tests/cpp-cases/*.cpp`（入力は `.stdin`）、サンプルは `samples/cpp/*.cpp`。
  英語のエラーの文面は `g++` と同じにする（C と同じ決まり。日本語は初学者向けの説明）
- **ストリーム**（`<iostream>`）：`cout`・`cin`・`cerr` は、ストリームという 1 つの値（`{ __type__: 'CStream' }`。ビューでは `cout` と書く）。
  左がストリームの `<<`・`>>` は、出力・入力をして、そのストリームを返す（`cout << a << b` の式評価のビューは、`cout << b` → `cout` と進む）。
  出力の書き方は `g++`（libstdc++）と同じ：整数は 10 進、`double` は既定で `%g`（有効数字 6 桁）、`bool` は `1`・`0`、`char` は文字、
  `char *`・`char` の配列は文字列、ほかのポインタはアドレス（`%p` と同じ見せかけの値）。`endl` は改行。
  入力は、空白を飛ばして型に合わせて読み、読めなければストリームを失敗の状態にする（C++11 から、読めなかった数の変数は 0。
  `while (cin >> x)` の条件は、失敗していなければ真）
- 段階ごとの決定（参照・多重定義・`new`/`delete`・`std::string` など）は、この ADR に追記する

## 理由

- C++ の入門のプログラムは、C の部分（式・配列・ポインタ・構造体）をそのまま含む。評価器を分けると、C で確かめたことをもう一度確かめることになる
- `g++` と比べるので、C と同じく「本物と同じに動く」ことをテストで確かめられる

## 影響

- C のテスト（`tests/cases/*.c` など）は、すべて `lang: 'c'` のまま通る
- 画面：C++ 版のサイトはサイトの直下（`web/`）。Phase 5d まで、直下には C 版へ移る案内のページ（Phase 4）を置く

## 追記（2026-11-30）：5a の前半（参照・多重定義・new/delete）

### 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-009 例 1〜4）。本物との比較は `tests/cpp-cases/01〜06`（出力）・`tests/cpp-compile-errors/`（エラーの行と文面）、
未定義動作は `tests/ub.test.js`（C++）。

```cpp
int x = 1;
int &r = x;          // 例 1：r は x の別の名前。r = 10; で x も 10。変数のビューの r の値は 10、型は int &
void inc(int &a);    //       inc(x) の中の a = … は x を書き換える。inc(x + 1) は「変数に結び付けます」（g++：cannot bind non-const lvalue reference…）

void show(int x);    // 例 2：show(1) は int の、show(2.5) は double の、show('z') は char の show を呼ぶ
void show(double x); //       show(5L)（どれにも同じくらい合う）は「どの show を呼ぶか決まりません」（g++：call of overloaded 'show(long int)' is ambiguous）

int *a = new int[3]; // 例 3：メモリのビューの HEAP の側に int [3] の箱。delete[] a; で薄く（freed）
delete a;            //       new[] を delete で解放すると止まる（ASan：alloc-dealloc-mismatch (operator new [] vs operator delete)）
                     //       解放し忘れは「delete していない領域が …」

int *p = malloc(sizeof(int));   // 例 4：C++ では void * を暗黙に変換できない（g++：invalid conversion from 'void*' to 'int*'）
```

### 決定

- **参照**：`int &r = x;` と参照の引数（`void f(int &a)`）。スコープには「結び付けた場所」（`{ __type__: 'CRef', ptr, to }`）を置き、
  読み書きはその場所を通す（左辺値の仕組みは C のポインタと同じ「箱＋ずれ」）。`const T &` は式の結果にも結び付けられる（一時的な箱を作る）。
  ビューでは、トレースの時点の参照先の値を見せる（記録するときの複製で、そのときの値を持たせる）。型の欄は `int &`。参照を返す関数はまだ
- **多重定義**：同じ名前の関数が 2 つ以上あるとき、引数ごとに「完全に一致・格上げ（char・short・bool → int、float → double）・変換」を比べ、
  どの引数でも負けず、どれかで勝つものを選ぶ（g++ と同じ考え方）。ポインタと整数の間の変換しかない候補は、g++ と同じく選んだうえで
  `invalid conversion … [-fpermissive]` で止める。関数の表は、引数の型を含めた鍵（`show(double)`）で引く。ビューでは関数の名前で見せる
- **new/delete**：`new T`・`new T(値)`・`new T[n]`、`delete`・`delete[]`。malloc と同じヒープの箱に、確保の仕方を記録し、組の違う解放・
  二重の解放・解放したあとの使用を止める（ASan の文面）。`new T` の数の箱は値が決まらない（`?`）。`new T()` は 0
- **C++ の型の名前**：`struct Point` を定義すると、`Point` だけで型の名前になる。`void *` から別のポインタへの暗黙の変換はエラー。
  C++ の診断の型は g++ と同じく `int*`・`const char*`（空白を置かない）
