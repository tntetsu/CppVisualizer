# ADR-012: 演算子の多重定義

- ステータス: 採用（Phase 7c）
- 日付: 2026-11-30

## 背景

Phase 5 までは、演算子の多重定義（`operator+` など）を「まだ対応していません」で止めていた。クラスを使う授業では、`Vec` の足し算・`cout << obj`・`operator<` で並べる `sort` がよく出てくる。

本物の C++ では、クラスのオブジェクトを使った演算子は、演算子の関数の呼び出しになる（`a + b` は `a.operator+(b)` か `operator+(a, b)`）。gdb もその関数のフレームで止まる（`Vec::operator+`・`operator<<`）。比べ方の関数を渡さない `sort` は、要素の `operator<` を libstdc++ の手順（ADR-010 の追記 6b）で呼ぶ。

## 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-012 例 1〜5）。本物との比較は `tests/cpp-cases/23_operators.cpp`・`samples/cpp/42_operators.cpp`（g++ の出力、gdb の変数の状態）、コンパイルエラーの文面は `tests/cpp-compile-errors/op_*.cpp`、まだ扱わない演算子は `tests/cpp.test.js`。

```cpp
Vec c = a + b;              // 例 1：Vec::operator+ のフレーム。this は &a、引数 o（const Vec &）は b の箱への矢印
cout << "v = " << v << endl;  // 例 2：operator<<(cout, v) のフレーム（os は cout）。返した os に << が続く
sort(ps.begin(), ps.end());   // 例 3：P の operator< を、libstdc++ と同じ順に呼ぶ（{5, 3, 8, 1, 9} なら 3,5 → 8,3 → …）
Vec c = a - a;              // 例 4：operator- がなければ「no match for 'operator-' (operand types are 'Vec' and 'Vec')」（g++ と同じ）
cout << a;                  //       operator<< がなければ、書く関数の形（ostream &operator<<(ostream &os, const Vec &v)）を添える
cout << 1 << endl;          // 例 5：式評価で endl を endl と書く（これまで [object Object] と書いていた。5a からの見え方の誤り）
```

## 決定

- **扱う演算子**：`+ - * / %`、`== != < > <= >=`、単項の `-`・`!`・`+`、`+= -= *= /=`、`<<`（`ostream &operator<<(ostream &, const T &)`）。メンバー関数でも、ふつうの関数でもよい。`[]`・`()`・`=`・`++`・`--`・型変換の演算子は「まだ対応していません」（`[]`・`=`・`++` は参照を返すのがふつうで、参照を返す関数がまだ使えない。`()` は関数オブジェクトで、gdb の道具がラムダ式と見分けられない）
- **選び方**：オペランドにクラスのオブジェクトがあれば、左のオペランドのクラスのメンバー関数（オペランドより引数が 1 つ少ないもの）を先に、なければふつうの関数を、多重定義の選び方（ADR-009 の追記 5a）で選ぶ。合うものがなければ g++ と同じ文面で止める
- **ストリーム**：`ostream &`・`istream &` の引数にはストリームそのものを渡し、`ostream &` を返す関数だけは参照を返してよい（`return os;`）。`ostream` の型の名前（`ostream`・`std::ostream`）を読む
- **sort**：比べ方の関数を渡さない `sort` で要素がクラスなら、`operator<` で比べる（コピーのコンストラクタ・デストラクタのあるクラスは、ADR-010 の追記と同じく「まだ対応していません」）
- **gdb との比較**：演算子の関数にもブレークポイントを置き（`rbreak main.cpp:operator`）、ライブラリ（`std::sort`）から呼ばれた `operator<` で止まって新しい呼び出しとして数える。`ostream &os` の値は、どちらの側も `<stream>` と書いて比べる

## 理由

- 演算子を関数の呼び出しに置き換えると、これまでの関数の呼び出しの仕組み（フレーム・参照の引数・コールスタック・呼び出しツリー）がそのまま使え、gdb の見え方とも合う

## 影響

- 参照を返す関数（`Vec &operator+=`・`int &operator[]`）は、まだ使えない（このリポジトリで直す。ADR-013 で済み）

## 追記（2026-11-30）：operator()

`operator()`（関数オブジェクト）は ADR-014（Phase 9）で対応した。gdb との比較の道具は、`Desc::operator()` をラムダ式と見分ける。型変換の演算子は、まだ「まだ対応していません」。
