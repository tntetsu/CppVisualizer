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

## 追記（2026-11-30）：5a の後半（std::string・範囲 for・auto）

### 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-009 例 5・6）。本物との比較は `tests/cpp-cases/08〜10`（g++ の出力・g++ + gdb の変数の状態）。

```cpp
string s = "banana";   // 例 5：変数のビューで s は "banana"（文字列は 1 つの値）
string t = s;          //       t は写し。t[0] = 'B'; でも s は "banana" のまま
t[0] = 'B';            //       s.size() は 6、s.find('z') は npos（18446744073709551615）
                       //       s[10] = 'x' は止める（範囲の外）。s.at(10) は g++ では std::out_of_range で止まる（例外はまだない）

int a[3] = {1, 2, 3};
for (int &v : a) {     // 例 6：「人」のステップで、各回の v が次の要素になる所で止まる（実行トレースに 1 行ずつ）
    v *= 2;            //       参照の v は a の要素そのもの。終わると a は {2, 4, 6}
}
auto n = 10;           //       auto は初期化子の型（int）
```

### 決定

- **std::string**：値の型（`CppString`。中身はバイトの列）。変数・構造体のフィールド・配列の要素に値として置き、代入・初期化・値渡しで写す。
  宣言しただけで空の文字列。`s[i]`（`s[s.size()]` は `'\0'`）、`+`・`+=`・比べる演算（バイトの辞書順）、
  メソッド（`size`・`length`・`empty`・`substr`・`find`・`at`・`front`・`back`・`push_back`・`pop_back`・`append`・`clear`・`c_str`）、
  `cout <<`・`cin >>`（1 語）・`getline`、`to_string`・`stoi`・`stod`。`at`・`substr` の範囲の外は、g++ と同じ `std::out_of_range` の文面で止める
  （例外は 5c で）。ビューでは `"banana"` と書く。メモリの箱としては描かない（中身の置き場所は本物では別の領域だが、入門では値として見せる）
- **範囲 for**：JS の for … of と同じ `ForOfStatement`。繰り返せるのは配列と `std::string`（`vector` は 5c）。ループの変数のスコープは 1 つで、
  各回の前に「次の要素があるか」（`RangeCheck`。範囲の式の所）を調べ、変数に次の要素を入れる（`LoopBinding`。「人」のステップが止まる。
  JavaVisualizer の拡張 for と同じ）。参照の変数（`int &v`）は要素そのものに結び付ける
- **auto**：初期化子の型（配列は先頭のポインタ、参照・const は外す。`auto &` は参照）
- **gdb との比較**：作りかけの `std::string`（宣言の行の途中）と、コンパイラが作る範囲 for の変数（`__for_range` など）は、比べる対象から外す

## 追記（2026-11-30）：5b（クラス）

### 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-009 例 7・8）。本物との比較は `tests/cpp-cases/11〜13`（g++ の出力・g++ + gdb の変数の状態）、
`tests/cpp-compile-errors/class_*.cpp`（エラーの行と文面）。

```cpp
class Account {
    int balance;                    // 例 7：a.deposit(50) の中では、コールスタックに Account::deposit(50)、変数に this（&a）。
public:                             //       メモリのビューで this から main の a の箱へ矢印。フィールドは a の箱の中
    Account(int b) : balance(b) {}  //       初期化リストの balance(b) で「人」のステップが止まる
    void deposit(int x) { balance += x; }
};
a.balance = 0;                      //       private のフィールド：止める（g++：'int Account::balance' is private within this context）

{
    Tracer b("b");                  // 例 8：ブロックの終わりで、作った逆の順にデストラクタ（~Tracer）が呼ばれる。
    Tracer c("c");                  //       c → b の順。コールスタックに Tracer::~Tracer が積まれる
}
cout << Tracer("t").get();          //       一時的なオブジェクトは文の終わり（出力のあと）で壊れる
Tracer m = make("m");               //       関数のローカルのオブジェクトを返す：写さず（デストラクタは 1 回。g++ の NRVO と同じ）
```

### 決定

- **クラスの定義**：`class`・`struct` に、フィールド・メンバー関数（クラスの中とクラスの外の `Counter::add`）・`public`/`private`・
  コンストラクタ（初期化リスト・委譲・多重定義・既定値）・デストラクタ。メンバー関数は関数（名前は `Counter::add`。gdb と同じ）で、
  呼ぶオブジェクトを指す `this` を引数のように持つ。メンバー関数の中のフィールドの名前は `this->` を省いた書き方
- **オブジェクトの値**：C の構造体と同じ箱（フィールドの配置・`sizeof` も本物と同じ。空のクラスは 1 バイト）。メモリのビューは C と同じ描き方
- **作る**：`Counter c("a")`・`Counter d;`・`Counter e = Counter(5);`（作る式は、この変数に直接作る）・`Counter f{1, 2}`（コンストラクタの
  ないクラスは集成体の初期化）・`new Counter(…)`・`new Counter[n]`。関数の中の `Tracer t(n);` は、lezer が関数の宣言と読むが、
  ( ) の中が型でなければオブジェクトの定義として読み直す。コンストラクタを呼ぶ前のオブジェクトのフィールドは `?`（`std::string` も）
- **壊す（デストラクタの時期）**：ブロック・関数の終わり（`break`・`return` でも）に、作った逆の順。値渡しの引数は関数の終わり。
  一時的なオブジェクトは文の終わり。`delete`・`delete[]`（後ろの要素から）。グローバルのオブジェクトは `main` のあと。フィールドの
  オブジェクトは、デストラクタの本体のあと宣言の逆の順。関数のローカルのオブジェクトを返すときは写さない（NRVO）。
  作る式を変数の初期化・引数・戻り値に使うときも写さない（C++17 の省略）
- **アクセス**：`private` のフィールド・メンバー関数をクラスの外から使うと、g++ と同じ文面で止める
- **まだ扱わないもの**：継承・`virtual`、演算子の多重定義、コピーコンストラクタを自分で書くこと、`static` のメンバー
- **gdb との比較**：コンパイラが作った関数（書いていないコンストラクタ・デストラクタ。関数の行がクラスの頭の行）の中には入らない。
  エンジンは、その中から呼んだフィールドのコンストラクタ・デストラクタも見せるが、比べるときは外す（フレームの印 `site: 'implicit'`）。
  `new[]`・`delete[]` で要素ごとに同じ所から続けて呼ぶものは、gdb の側の道具では 1 回に見えるので、1 回に数える。
  同じ関数を同じ深さで続けて呼んだ別の呼び出しは、戻り先のアドレスで見分ける（C の比較にも効く。C はすべて通ったまま）

## 追記（2026-11-30）：5c（vector・map・例外）

### 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-009 例 9〜11）。本物との比較は `tests/cpp-cases/14〜17`（g++ の出力・g++ + gdb の変数の状態）。

```cpp
vector<int> v = {5, 3, 8};   // 例 9：配列タブに v のマス目。v.push_back(1); でマスが増え、sort(v.begin(), v.end()); で並ぶ
int sum(const vector<int> &w);  //    sum の中の w（参照）も配列タブに出る（main の v と同じ箱）。v[5] は止める（範囲の外）

map<string, int> count;      // 例 10：メモリのビューで、count からヒープの側の map<string, int> の箱へ矢印。マスは "cat" : 2
for (auto &p : count) { … }  //       p は箱のマス（その要素）への矢印。型は pair<string, int> &

try {                        // 例 11：throw で、例外が抜けるブロック・関数のオブジェクトのデストラクタが順に呼ばれ、
    v.at(10);                //       合う catch の引数に値が入る所（CatchBinding）で「人」のステップが止まる。
} catch (const out_of_range &e) {   // e.what() は libstdc++ と同じ「vector::_M_range_check: __n (which is 10) >= this->size() (which is 3)」
}                            //       捕まえられなければ「terminate called after throwing an instance of 'std::out_of_range'」で止める
```

### 決定

- **vector**：値の型。C の配列と同じ箱（JS の配列に箱の情報 `__c`）で、要素の数が変わる。配列タブ・実行トレースの図・メモリのビュー（フレームの中の箱）で配列と同じに見える。
  `v[i]`（範囲の外は止める）、`push_back`・`pop_back`・`size`・`empty`・`clear`・`front`・`back`・`at`・`resize`、`begin`/`end`（`sort`・`reverse` の範囲だけ）。
  作り方：`vector<int> v;`・`v(n)`・`v(n, 値)`・`= {…}`・`{…}`・`vector<int>(n)`・2 次元。`<algorithm>` の `sort`・`reverse`（vector と配列の範囲）・`max`・`min`・`swap`
- **map**：値の型。要素は `pair<K, V>`（`first`・`second` の構造体）をキーの順に並べたもの。キーは数・文字・文字列。`m[k]`（なければ足す）・`at`・`count`・`erase`・
  `size`・`empty`・`clear`、`= {{k, v}, …}`、範囲 for（`auto &p` は要素そのもの）。メモリのビューでは、本物と同じくヒープの側の箱（キー → 値のマス）
- **例外**：`throw 式;`・`throw;`、`try`・`catch (型 名前)`・`catch (...)`。標準の例外（`exception`・`logic_error`・`runtime_error`・`out_of_range`・`invalid_argument` など。継承の関係で捕まえる）と
  `what()`。ライブラリが投げる例外（`at`・`substr`・`stoi`）の `what()` は libstdc++ と同じ文面。例外がブロック・関数を抜けるときは、作ったオブジェクトのデストラクタを逆の順に呼ぶ。
  捕まえられなければ g++ と同じ terminate の文面で止める
- **参照の見せ方**：配列・構造体・vector・map を指す参照は、値を写して見せずに、その箱（map ならその要素のマス）への矢印にする
- **変数の型の欄**：別のブロックで同じ名前・違う型の変数を宣言しても、その時点の型を見せる（フレームの型の表を書くたびに新しくする。C にも効く）
- **まだ扱わないもの**：`insert`・`erase`（vector）・`find`（map。`count` で調べる）などイテレータを使う書き方、`sort` の比べ方の関数・ラムダ式、`greater<int>()` などのテンプレート、
  `set`・`pair` を自分で作ること、自分の例外のクラス（継承がまだ）
- **gdb との比較**：`vector`・`map`（libstdc++ の表示の仕組みで読む）・標準の例外を読む。例外を捕まえた所で止まる（`catch catch`）。例外が抜けるときのデストラクタ
  （ライブラリの中から呼ばれ、gdb は止まらない）は比べない（`site: 'unwind'`）。map の範囲 for は、次の要素へ進む所でループの変数を見せない（gdb と同じ見え方）

## 追記（2026-11-30）：5d（サンプル・マニュアル・公開）

### 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-009 例 12・14）と `tests/cpp.test.js`（例 13）。

```cpp
ListNode *head = nullptr;    // 例 12：C++ 版のビューでは、どこも指さないポインタを nullptr と書く（C 版は NULL のまま）
                             //       コールスタック・メモリのビュー（next : nullptr）・式評価で同じ

class B : public A { … };    // 例 13：「クラスの継承（class B : public A） はまだ対応していません」で止める。
                             //       これまでは : public A を黙って読み飛ばし、A のフィールドが B になかった

long a[3] = {1, 2, 3};       // 例 14：変数のビューで、a を変えていない行（x = 5;）では a をオレンジの太字（変わった）にしない。
x = 5;                       //       これまでは long の値を含む配列・構造体が、いつも変わったように見えた（C 版も同じ）
```

### 決定

- **サイト**：C++ 版をサイトの直下（`…/CppVisualizer/`）に置く。C 版は `…/CppVisualizer/c/` のまま。直下の C 版への案内のページはやめる
- **サンプル**：C 版のサンプルを C++ の書き方（`cout`・`vector`・`new`・参照）に写したもの（探索・ソート・数学・データ構造・課題）と、
  C++ の機能を 1 つずつ見せるもの（参照・`string`・`new`/`delete`・クラス・コンストラクタとデストラクタ・多重定義・`vector`・`map`・例外・`static`・`cin`）。
  すべて本物の g++ と出力・変数の状態を比べる（`tests/oracle.test.js`・`tests/line-state.test.js`）
- **`nullptr` の表示**：値の見せ方を言語ごとに作る（`makeValueModel(nullText)`）。C++ では `nullptr`、C では `NULL`
- **まだ対応していない書き方を、変換の前に止める**：継承・`virtual`・`friend`・演算子の多重定義・テンプレートの定義・ラムダ式・名前空間の定義。
  `@lezer/cpp` は正しく読むが、変換の途中で紛らわしい構文エラーになるか（`template <…>` を「ここに書けません」とする）、黙って読み飛ばしていた（継承）。
  ソースの先頭にあるものから「〜はまだ対応していません」で止める
- **long の値を JSON にできるようにする**：エンジンは long・long long を BigInt で持つ（ADR-002）。画面は値が変わったかを `JSON.stringify` で比べ、
  JSON にできない値は「変わった」とみなすので、long を含む配列・構造体がいつも変わったように見えた。言語プロファイル（`src/lang/c.js`）で、
  BigInt を `"5n"` のような文字列として JSON にできるようにする（画面は変えない）
- **マニュアル**：C 版のマニュアルを写して、C++ 版（`manual/cpp/`。日本語・英語）を作る。画像は C++ のサンプルで撮る（`node scripts/capture-manual-screenshots.mjs cpp`）
