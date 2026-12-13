# ADR-029: 範囲 for の構造化束縛（for (auto &[k, v] : m)）を動かす

- ステータス: 採用（2026-12-12、田中さんが「XR-054 の構造化束縛から直してください」と選んだ）
- 日付: 2026-12-12
- 元: 台帳 XR-054（構造化束縛でエンジンが内部の誤りで落ちる）。ADR-028 の Known Limitations

## 背景

`map` を範囲 for で回すときの定番の書き方 `for (auto &[k, v] : m)`（構造化束縛。C++17）で、エンジンが内部の誤り（`Cannot read properties of null (reading 'from')`）で落ちていた。`for (auto &p : m)` と `p.first` は動く。範囲 for の外の宣言 `auto [a, b] = p;` は、誤りではない書き方なのに「構文エラー」と言っていた。

田中さんの方針は「各言語で似た機能をできるだけそろえる」（台帳 XR-054 の元）。JS の `for (const [k, v] of m)`・Python の `for k, v in d.items()`・Go の `for k, v := range m` は、どれも各回の `k`・`v` を変数として見せる。

## 決定

1. **範囲 for の構造化束縛を動かす**。`auto`・`auto &`・`const auto &` の 3 つの受け取り方で、分けられるのは `map` の要素（`first`・`second`）・構造体（public のフィールドだけで、基底クラスがないもの）・配列
2. **名前ごとに、要素の中の場所を受け持たせる**。`auto &` なら各名前は要素の中を指す参照（変数のビューは `const string &`・`int &` と書き、メモリのビューは要素への矢印）。`auto` なら要素の写しの各部分（書き換えても元は変わらない）。`map` のキー（`first`）はいつも const
3. **各回の名前への結び付けは 1 つの「人」のステップ**（今の範囲 for の LoopBinding と同じ。各回で `[k, v]` の所に止まる）
4. 前の回の名前は、for の行に戻った所でも見せる（gdb と同じ。`map` の `for (auto &p : m)` の `p` は見せない、という今の振る舞いとは違うが、どちらも gdb に合わせた）
5. 誤りは g++ と同じ文面で止める：名前の数が合わない（`only 1 name provided for structured binding`・`3 names provided for structured binding`）、分けられない要素（`cannot decompose non-array non-class type 'int'`）、型が auto でない（`structured binding declaration cannot have type 'int'`）、`const auto &` の名前への代入（`assignment of read-only reference 'v'`）
6. **範囲 for の外の宣言 `auto [a, b] = p;` は「まだ対応していません」**（`structured binding declarations are not supported yet`）。構文エラーとは言わない。基底クラス・public でないフィールドのあるクラスも「まだ対応していません」

## 利用者に見える例（tests/adr-examples.test.js の ADR-029 例 1〜4）

例 1：

```cpp
map<string, int> score;
score["bob"] = 70;
score["alice"] = 85;
for (auto &[name, s] : score) {
    s += 5;
}
cout << score["alice"] << " " << score["bob"] << endl;
```

- 出力は `90 75`（`s` を書き換えると map の値が変わる）
- 各回で `[name, s]` の所に止まる。止まった後の変数のビューは、1 回目が `name` = `"alice"`・`s` = `85`、2 回目が `"bob"`・`70`
- 変数の型は `const string &`・`int &`。メモリのビューで、`name`・`s` から map の要素へ矢印が出る
- 表示されない：エンジンの内部の誤り

例 2：`for (auto [x, y] : pts)` で `x = 0;` としても、`pts[0].x` は 1 のまま（写し）。`int g[2][2]` を `for (auto &[a, b] : g)` で回すと、`b = a;` で `g` が変わる

例 3：`for (const auto &[k, v] : m) { v = 2; }` は、g++ と同じ `assignment of read-only reference 'v'` で止まる。`for (auto &[k] : m)` は `only 1 name provided for structured binding`、`vector<int>` を `[a, b]` で回すと `cannot decompose non-array non-class type 'int'`

例 4：`auto [a, b] = p;`（範囲 for の外）は「構造化束縛の宣言（auto [a, b] = …;） はまだ対応していません」と言う（英語は `structured binding declarations are not supported yet`）

本物との比べ：`tests/cpp-cases/38_structured_bindings.cpp`（g++ と出力、gdb と各行の変数の状態）、`tests/cpp-compile-errors/sbind_*.cpp`（g++ と行・文面）。

## 影響

- 変えたもの：`src/engine/parse.js`（範囲 for の `[ ]` を読む・宣言の形を止める）、`src/engine/check.js`（名前の型と数、const）、`src/engine/interpreter.js`（各回の結び付け）
- サンプルは変えない（test:dom の表示は変わらない）
- マニュアル（C++ 版の日英）・README の使える範囲に足した。インタープリター単体の Known Limitations は、構造化束縛の行を宣言の形の行に替えた（次の版の変更の記録に書く）
- 前からある抜け（今回は直さない）：`for (auto &p : m)` の `p.first = "x"`（map のキーの書き換え）を止めていない。g++ はエラーにする

## 追記（2026-12-13、ADR-035）

決定 6 を変えた：範囲 for の外の構造化束縛の宣言（`auto [a, b] = p;`・`auto &[a, b] = p;`・`const auto &[a, b] = f();`）は、関数の中なら動く（[ADR-035](ADR-035-structured-binding-declarations.md)）。関数の外・`static`・`( )`・`{ }` の初期化は「まだ対応していません」。例 4 は「動く・関数の外はまだ」を確かめる形に直した。あわせて、`const auto [a, b]`（範囲 for でも）の名前への代入の文面を、g++ と同じ `assignment of read-only reference` にした（前は `read-only variable`）。
