# ADR-025: const の string・vector・map・クラスのオブジェクトを書き換えることを止める

- ステータス: 採用（2026-12-05、田中さんが const の残りのうち「const の string・vector・クラス」を選んだ）
- 日付: 2026-12-05
- 元: ADR-024 の「決定」3（まだ確かめないもの）

## 背景

ADR-024 で、const の変数・引数・参照・オブジェクトのフィールドへの代入を止めた。しかし、const の string・vector・map・クラスのオブジェクトは、メンバー関数・演算子・添字を通して書き換えられた。g++ はコンパイルエラーにするのに、エンジンは書き換えて動いた：

| 書き方 | g++ のエラー | 直す前のエンジン |
|---|---|---|
| `const string s` の `s.push_back('d')`・`s.clear()` | `passing 'const std::string' {aka …} as 'this' argument discards qualifiers [-fpermissive]` | 書き換えた |
| `s += "x"`・`s = t` | `no match for 'operator+=' (operand types are 'const std::string' {aka …} and 'const char [2]')` | （ADR-024 の文面で止めた。g++ と違う） |
| `s.append(t)` | `no matching function for call to 'std::__cxx11::basic_string<char>::append(std::string&) const'` | 書き換えた |
| `const vector<int> v` の `v.push_back(4)`・`v.pop_back()`・`v.clear()`・`v.resize(3)` | `passing 'const std::vector<int>' as 'this' argument discards qualifiers [-fpermissive]` | 書き換えた |
| `v[0] = 5`・`v.at(i + 1) = 0`・`v.back() = 0`・`s[0] = 'x'` | `assignment of read-only location 'v.std::vector<int>::operator[](0)'` など | 書き換えた |
| `const map<string, int> m` の `m["a"]`・`m.erase("a")`、`m.at("a") = 1` | `passing 'const std::map<…>' …`、`assignment of read-only location 'm.std::map<…>::at(…)'` | 書き換えた |
| `void show(const Counter &c) { c.add(); }`（`add` は const でない） | `passing 'const Counter' as 'this' argument discards qualifiers [-fpermissive]` | 呼んだ |
| const のメンバー関数の中の `deposit(0)`・`this->p.set(1)` | 同じ | 呼んだ |
| `const Vec a` の `a + b`（`operator+` が const でない）、`m += 50` | `no match for 'operator+' (operand types are 'const Vec' and 'Vec')`、`passing 'const Money' …` | 呼んだ |
| `for (int &x : v)`（v が const）、`for (auto &c : s)` の `c = 'x'` | `binding reference of type 'int&' to 'const int' discards qualifiers`、`assignment of read-only reference 'c'` | 書き換えた |
| `void shout(string &s)` に const の文字列を渡す・`int &r = a;`（a が const） | `binding reference of type 'std::string&' {aka …} to 'const std::string' {aka …} discards qualifiers` | 結び付けた |
| `getline(cin, line)`・`swap(b, a)`・`cin >> n`（line・a・n が const） | `no matching function for call to 'getline(std::istream&, const std::string&)'` など | 書き換えた |
| `sort(v.begin(), v.end())`（v が const） | ライブラリの中で `assignment of read-only location '__first.…::operator*()'` | 並べ替えた |

## 決定

1. const のオブジェクトで、オブジェクトを書き換えるメンバー関数・演算子を使ったら、g++ と同じ文面のコンパイルエラーにする（`check.js` の `methodCall`・`operatorCall`・`stringMethod`・`vectorMethod`・`mapMethod`・`lvalue`・`discardsError`）。const のオブジェクトは、ADR-024 の `readOnly` で決める（const の変数・引数・const の参照・const のオブジェクトのフィールド・const のメンバー関数の中の自分）。これに、const の vector・文字列の要素（`v[i]`・`s[i]`・`at`・`front`・`back`）と const の map の `at` の値を足した
2. メンバー関数は、`const` を付けたものだけを const のオブジェクトで呼べる（宣言に `const` の印を持たせた。`parse.js` の `protos`、`check.js` の `ov.isConst`）
3. const のものを、const でない参照（引数・変数・範囲 for の変数）に結び付けたら止める。`for (auto &x : v)` の `x` は、v が const なら const の参照にする（書き換えると `assignment of read-only reference 'x'`）
4. g++ の文面の書き方：string は `'const std::string' {aka 'const std::__cxx11::basic_string<char>'}`、入れ子のテンプレートは `std::vector<std::vector<int> >`、vector の要素のオブジェクトは `'const __gnu_cxx::__alloc_traits<std::allocator<P>, P>::value_type' {aka 'const P'}`、添字は整数のリテラルと `size_t` 以外を `((std::vector<int>::size_type)i)` と書き、参照・要素を通すと `(& v)->`、const のメンバー関数の中の自分は `((const Q*)this)->Q::v`（ADR-024 の配列のフィールドも同じ書き方にした）
5. `sort`・`reverse` の const の範囲は、g++ はライブラリの中で止める（エラーの行がプログラムの中にない）。エンジンは呼んだ行で、g++ の最初のエラーと同じ文面で止める
6. `int get()` と `int get() const` の多重定義（const のオブジェクトには const の方を選ぶ）は「まだ対応していません」で止める（前は「定義が 2 つあります」と誤って止めた）
7. まだ確かめないもの：const へのポインタの指す先（`const P *q` の `q->set(2)`・`*p = 2`）、`const int *` を `int *` に入れること（次の候補）

確かめ方：この ADR で足した `tests/cpp-compile-errors/const_*.cpp` の 23 本を g++ の最初のエラーと比べる。止めすぎないことは `tests/cpp-cases/37_const_objects.cpp`（const のメンバー関数・const の参照・要素を読む・写してから書き換える。g++ の出力・gdb の状態と一致）。

## 見つけて直したもの

- 関数の中の `string &r = s;` を、`string & r = s` の式と読んでいた（「string が宣言されていません」と止めた。g++ は通す）。`parse.js` で `string` を型の名前として扱う
- クラスのフィールドの vector を範囲 for で回すと（`for (const string &t : titles)`）、要素を vector の中身でなく、オブジェクトの箱の中から数えていた（要素が 2 つ以上だと「配列 shelf の範囲の外を読もうとしました」で止まった）。`interpreter.js` の `forOf` で、vector の要素は vector の中身から取る
- `const P r{};`・`const int a[3]{1, 2, 3};`（`=` のない `{ }` の初期化）の const を落としていた

## 利用者に見える例（tests/adr-examples.test.js の ADR-025 例 1〜4）

```cpp
const string name = "Alice";
name += "!";            // 例 1：「name は const の変数なので、+= で書き換えることはできません」
name.push_back('!');    //       「name は const の文字列なので、中身を書き換える push_back は使えません」

void show(const Counter &c) {
    c.add();            // 例 2：「c は const のオブジェクトなので、中身を書き換える add() は使えません
}                       //        （const のオブジェクトで呼べるのは、const を付けたメンバー関数だけです）」

const vector<int> v = {1, 2, 3};
v[0] = 5;               // 例 3：「v[0] は const の vector の要素なので、代入することはできません」
v.push_back(4);         //       passing 'const std::vector<int>' as 'this' argument discards qualifiers

// 例 4：読むだけなら止めない。const のメンバー関数を呼ぶ・要素を読む・写してから書き換える・string &r = s;・
// フィールドの vector の範囲 for（4 2 3 xy と表示される）
```

4 つとも、直す前のコードで失敗することを確かめた（例 4 は、`string &r = a;` と、フィールドの vector の範囲 for で失敗した）。

## 影響

- `check.js`（上の 1〜6）、`parse.js`（メンバー関数の宣言の const、`const P r{};` の const、`string &r = s;`）、`interpreter.js`（範囲 for のフィールドの vector）。画面は変えていない
- 前から正しく動いていたプログラムは変わらない（g++ がエラーにするものだけを止める。全サンプル・全テストケースで確かめた）
