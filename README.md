# CppVisualizer

<!-- 反映済み: ADR-054 -->

> 🚀 **[Live Demo（C++ 版）](https://tntetsu.github.io/CppVisualizer/)**・**[Live Demo（C 版）](https://tntetsu.github.io/CppVisualizer/c/)** — GitHub Pages でホスト中

> [English README](README.en.md)

> 📖 **使い方（利用者向けマニュアル）：[C++ 版](manual/cpp/manual.html)・[C 版](manual/c/manual.html)** — 画面右上の「?」ボタンからも開けます

C と C++ のプログラムの実行過程をステップごとに可視化する、プログラミング教育用の Web アプリケーションです。1 つのインタプリタで C と C++ の両方を動かし、サイトを 2 つに分けて公開しています：C++ 版（**CppVisualizer**。サイトの直下）と C 版（**CVisualizer**。`c/`）。

JavaScript 版の [JSVisualizer](https://github.com/tntetsu/JSVisualizer)・Python 版の [PyVisualizer](https://github.com/tntetsu/PyVisualizer)・Java 版の [JavaVisualizer](https://github.com/tntetsu/JavaVisualizer) と同じ画面・同じ **12 種類の可視化ビュー**で、C・C++ のプログラムを式・文・関数の呼び出しの各粒度でステップ実行できます。

![CppVisualizer の実行画面](manual/cpp/ja/screen-run.png)

ブラウザで開くだけで使えます（C・C++ のコンパイラのインストールは要りません）。コードはすべてブラウザの中で実行され、サーバーには送られません。

---

## 特徴

### ポインタ・参照とメモリを矢印で見せる

C・C++ の学びの中心は、ポインタとメモリです。メモリのビューでは、関数ごとの変数（スタック）と、`malloc`・`new` で確保した領域（ヒープ）を分けて描き、**ポインタと参照を、指している変数・配列の要素・箱への矢印**で示します。C では `swap(&x, &y)` の中の `p`・`q` から呼び出し元の `x`・`y` へ、C++ では参照の引数・メンバー関数の `this` から、それが指すオブジェクトへ矢印が引かれます。`free`・`delete` した領域・終わった関数の変数は点線で、解放し忘れた領域はオレンジの枠で描きます。

| C：ポインタ（`swap`） | C++：参照（`swap_values`） | C++：メンバー関数の `this` |
|---|---|---|
| ![swap の中の p・q が main の x・y を指す](manual/c/ja/view-memory.png) | ![参照の a・b が main の x・y を指す](manual/cpp/ja/view-memory.png) | ![this が main のオブジェクト a を指す](manual/cpp/ja/view-memory-class.png) |

変数などのビューでは、ポインタを `&x`・`&a[2]`・`&s.y` のように式で書き、値を入れていない変数を `?` で示します。C++ の `vector` は配列と同じマス目で、`map` はキー → 値の箱で、`string` は文字列で見せます。

### 未定義動作を見つけて説明する

本物の C・C++ では結果が決まらない誤り（**未定義動作**）を、まねずに、その場で見つけて止まり、説明します：配列・`vector` の範囲の外、`free`・`delete` したあとの領域の使用、二重解放、`new[]` と `delete` の取り違え、値を入れていない変数の読み出し、`NULL`・`nullptr` の参照、終わった関数の変数をポインタで使うこと、`vector` が領域を取り直す前に取った参照・ポインタ・イテレーターを使うこと、`int` のあふれ、など。プログラムの終わりには、解放し忘れた領域を知らせます。

### C・C++ 用に書いたインタプリタと、本物の gcc・g++ との比較

プログラムは、組み込みの C・C++ のインタプリタ（JavaScript で書いたもの）で動かします。型の大きさ（`int` 4 バイト・ポインタ 8 バイト）、整数の割り算とあふれ、`unsigned` の折り返し、`printf` の書式、C++ のデストラクタが呼ばれる時期、例外の `what()` の文面まで、64 ビットの Linux の `gcc`・`g++` と同じに動きます。

正しさは、同じプログラムを本物の `gcc`・`g++` でも実行して比べるテストで確かめています。出力だけでなく、**`gdb` で 1 行ずつ取り出した変数の状態の変化**も比べます（[テスト](#テスト)）。

### エラーと注意

構文エラー・コンパイルエラーは、日本語では初学者向けの説明を、英語では `gcc`・`g++` と同じ文面を表示します。`gcc`・`g++` が警告するけれど意味の決まっている書き方（`if (x = 1)`・使っていない変数など）は、実行を止めずに「注意」として知らせます。

### ステップ実行と可視化ビュー

ステップ実行（式・人・文・関数の 4 粒度 × 前後）と 12 種類のビュー（変数・実行トレース・コールスタック・ライフタイム・メモリ・式評価・置換・制御フロー・ヒートマップ・呼び出しツリー・配列・オブジェクト）は JSVisualizer と共通です。詳しくはマニュアル（[C++ 版](manual/cpp/manual.html)・[C 版](manual/c/manual.html)）を見てください。

## 使える C・C++ の範囲

**C**（C17）：

`int`・`long`・`short`・`char`・`unsigned`・`double`・`float`・`bool`・`size_t`・`int32_t`（`<stdint.h>` の型）、配列（1 次元・2 次元）、ポインタ（ポインタのポインタも）、構造体（`typedef`）、`enum`、`const`、`if`・`while`・`do`／`while`・`for`・`switch`・`goto`（ラベル。入れ子のループを一度に抜ける・後片付けへ飛ぶ。C++ で初期化を飛び越える `goto` は g++ と同じ誤り）、関数（値渡し・ポインタ渡し・配列の受け渡し・構造体の受け渡し・再帰・プロトタイプ・`static` の変数）、グローバル変数、`#include <…>`・`#define`。ライブラリは `printf`・`scanf`・`puts`・`fgets`・`sprintf`、`malloc`・`calloc`・`realloc`・`free`、`string.h`・`math.h`・`ctype.h` の主な関数、`rand`（本物と同じ列）。

関数へのポインタと `qsort`・`bsearch`（比べ方の関数を本物の glibc と同じ順に呼ぶ）、可変長引数の関数（`int sum(int n, ...)` と `<stdarg.h>`。渡された値の並び `...` と、次に読む値を指す `va_list` が見えます）、`assert`（`<assert.h>`。成り立たないと、その行で止まって条件を見せます。`#define NDEBUG` を前に書くと何もしません）も使えます。

スレッド：`<pthread.h>` の `pthread_create`・`pthread_join`・`pthread_detach`・`pthread_exit`、`pthread_mutex_t`（`lock`・`unlock`・`trylock`）、`pthread_cond_t`（`wait`・`signal`・`broadcast`）、`<unistd.h>` の `sleep`・`usleep`（`usleep` は gcc と同じく `#define _DEFAULT_SOURCE` を書いたとき）、`<stdatomic.h>` の `atomic_int`・`_Atomic int`・`atomic_fetch_add` など。引数と戻り値の `(void *)(intptr_t)1` も使えます。流れのビューにスレッドごとの見出しと状態が出ます。スレッドは待つ所でだけ切り替わり、何度動かしても同じ順になります。データ競合は本物の ThreadSanitizer と同じ所で、`join` したスレッドの `join`・持っていない mutex の `unlock` などは未定義動作として止めます。

まだ使えないもの：文・宣言・型に展開するマクロ、条件つきの前処理（`#if`・`#ifdef`）、関数の中の関数（gcc の拡張）、ASCII でない名前（`int π`）、関数へのポインタの型へのキャスト、配列へのポインタ、可変長の配列、`union`、ビットフィールド、ラベルのアドレス（`&&名前`。GNU の拡張）、ファイルの読み書き。

**C++**（C++17）：C の範囲に加えて、`cout`・`cin`・`getline`、書式の操作子（`<iomanip>` の `setw`・`setfill`・`setprecision` と、`fixed`・`left`・`hex`・`boolalpha` など）、文字列のストリーム（`<sstream>` の `stringstream`・`ostringstream`・`istringstream`。中身の文字列と読む位置が `"12▸ 34 56"` のように見えます）、参照（参照渡し）、関数の多重定義・引数の既定値、`new`／`delete`（`new[]`／`delete[]`）、`nullptr`、`auto`（関数の戻り値の `auto` も）、範囲 `for`（構造化束縛 `for (auto &[k, v] : m)` も。`begin()`・`end()` を書いた自分のクラスも回せる）、構造化束縛の宣言（`auto [q, r] = divmod(17, 5);`）、可変長引数の関数（`<cstdarg>`）、`string`、`vector`（`emplace_back` も。イテレーターの範囲から作る `vector<int> w(v.begin(), v.end());` も）、`deque`（`push_front`・`pop_front`。先頭に足しても、前に取った参照は同じ要素を指したまま）、`map`、`pair`（`make_pair`・比較。`return {a, b};` のような式の中の `{ }` も）、`queue`・`stack`・`priority_queue`（`greater` も）・`set`（`operator<` を書いた構造体・比べ方の型・ラムダ式の比べ方 `decltype(cmp)` も）、`unordered_map`・`unordered_set`（範囲 `for` で回す順とバケツの数も本物と同じ。`reserve` も）、`multiset`（同じ値の並びも本物と同じ）、イテレーター（`auto it = v.begin();`・`m.find(k)`・`v.erase(it)`。`end()` の要素を使う・使えなくなったイテレーターを使うのは未定義動作として止める）、`<algorithm>` の `sort`（比べ方の関数・ラムダ式も。libstdc++ と同じ順に呼ぶ）・`reverse`・`max`・`min`・`swap`・`find`・`count`・`max_element`・`min_element`・`lower_bound`・`upper_bound`・`binary_search`、関数（ラムダ式・関数・関数オブジェクト）を渡す `find_if`・`find_if_not`・`count_if`・`all_of`・`any_of`・`none_of`・`for_each`・`transform`・`remove_if`（渡した関数は本物と同じ順・同じ回数に呼ぶ）と `fill`・`copy`・`remove`・`unique`、`<numeric>` の `accumulate`・`iota`・`gcd`・`lcm`、`<iterator>` の `distance`・`next`・`prev`・`advance`、スマートポインタ `unique_ptr`・`shared_ptr`・`weak_ptr`（`make_unique`・`make_shared`・`std::move`。HEAP の箱を指す矢印と持ち主の数 `use_count` が見え、本物と同じ時点に自動で解放する。`shared_ptr` の循環は解放し忘れとして知らせる）、スレッド `std::thread`（`join`・`detach`・`vector<thread>`・`std::move`・`this_thread::sleep_for`）・`mutex`（`lock_guard`・`unique_lock`・`scoped_lock`・`std::lock`）・`atomic<int>`・`condition_variable`（`wait`・`notify_one`・`notify_all`）・`std::async` と `future`・`promise`（流れのビューにスレッドごとの見出しと状態が出る。スレッドは `join`・`sleep_for`・`mutex`・`wait`・`get` を待つ所でだけ切り替わり、何度動かしても同じ順になる。同期のない読み書き（データ競合）は、本物の ThreadSanitizer と同じ所で未定義動作として止める。`system_error`・`future_error` は `catch` で捕まえられる）、ラムダ式（キャプチャ `[x]`・`[&x]`・`[=]`・`[&]`）、クラス（`public`／`private`／`protected`・メンバー関数・コンストラクタ・デストラクタ（`vector` に入れた要素も、本物と同じ順に壊す）・クラスの中のクラス・`using iterator = int *;`）、継承と仮想関数（`virtual`・`override`・純粋仮想関数・仮想デストラクタ）、演算子の多重定義（`+`・`==`・`<`・`+=`・`cout << obj`・イテレーターの `*it`・`it->x` など）、例外（`try`／`catch`／`throw` と標準の例外）。

参照を返す関数（`int &first(…)`・`Vec &operator+=`・`operator[]`・`operator=`・`++`）、関数オブジェクト（`operator()` を書いたクラス。`sort` の比べ方にも渡せる）、型変換の演算子（`operator int()`・`explicit operator bool()`）、static のメンバー（`static int count;`・`Counter::total()`）、キャストの `int(x)`・`static_cast<int>(x)` も使えます。

テンプレート（`template <typename T>`）：関数テンプレート（`maxOf(3, 5)` のように引数から型を決める・`maxOf<double>(…)` と書く）と、クラステンプレート（`Stack<int>`。メンバー関数はクラスの中で定義）が使えます。コールスタックには `maxOf<int>` のように決まった型が付き、変数は実際の型（`int a`）で表示します。

型の別名 `using I = int;`、`constexpr` の変数と関数（`const int N = 5;`・`constexpr int N = 5;` は配列の大きさに使える）、`0b101`・`1'000'000`。

ブロックの中の `using namespace std;`、名前のない引数、`enum` の名前の型（`Color c`）。

まだ使えないもの：`enum class`、クラスの中の `enum`、`auto v = {1, 2, 3};`、`if constexpr`、条件の中の宣言（`if (int n = f(); n > 0)`）、`static_assert`、`= default`・`= delete`、属性（`[[nodiscard]]`）、多重継承、テンプレートの特殊化・型でないパラメータ（`template <int N>`）・既定の型引数・クラスの外でのクラステンプレートのメンバー関数の定義・関数テンプレートの多重定義、`mutable`・`auto` の引数のラムダ式、逆向きのイテレーター（`rbegin`）・`stable_sort`・`next_permutation`・`copy_if` などほかのアルゴリズム・`back_inserter`・ふつうの関数の `begin(r)`・`end(r)` で回す範囲 `for`、クラスの中の `enum`、比べ方の型を書いた `map<K, V, Cmp>`・`multimap` などほかのコンテナ、`vector` どうしの比べる演算（`v == w`）、`unordered_map` の自分で書いたハッシュの型。

## ライブラリとして使う（c-interpreter・cpp-interpreter）

画面と同じエンジンを、C・C++ のインタープリター単体としても配っている（0.x。トレースの形式は変わりうる）。ブラウザだけで C・C++ を実行し、実行の過程（トレース）を式の評価の単位で受け取れるので、自分の可視化・自動採点・学習ログの分析に組み込める。未定義動作は種類つきのエラーで返すので、「たまたま動く」誤りも見分けられる。

```js
import { run, createDebugger, toJSON } from 'https://tntetsu.github.io/CppVisualizer/lib/c-interpreter-0.1.23.js';

const result = run(`#include <stdio.h>
int main(void) {
    int a[3] = {1, 2, 3};
    int *p = &a[1];
    printf("%d\\n", p[2]);
    return 0;
}`);
result.status;   // 'runtime-error'（プログラムの誤りでは投げず、状態と error を返す）
result.error;    // { type: 'UndefinedBehavior:out-of-bounds', message: "index 3 out of bounds for type 'int [3]'", line: 5, column: 20 }
result.trace;    // イベントの配列（式・文の評価の始めと終わり。その時点の変数の写しを持つ）

const dbg = createDebugger(result);   // 画面と同じ「人」の単位のステップ実行
```

C++ は `cpp-interpreter-0.1.23.js`（API は同じ）。Node の CLI（`node c-interpreter-cli-0.1.23.mjs main.c --trace out.json`）もある。API・トレースの形式・値の JSON の形（ポインタは指す箱と位置）・扱えないもの（Known Limitations）・版の付け方は [docs/library.md](docs/library.md)、最小の利用例は [lib/example.html](lib/example.html)。

## 動かし方

兄弟ディレクトリに、共通コア（JSInterpreter の作業ブランチ `feature/interp-core`）と画面（JSVisualizer の作業ブランチ `feature/multilang`）が必要です。

```bash
git -C ../JSInterpreter worktree add ../JSInterpreter-core feature/interp-core
git -C ../JSVisualizer worktree add ../JSVisualizer-multilang feature/multilang
npm install
node scripts/build.mjs --serve   # http://127.0.0.1:8125/（C++ 版）・http://127.0.0.1:8125/c/（C 版）
npm run doctor                   # 開発環境の点検（gcc・gdb・兄弟の worktree・Chromium）
```

## テスト

```bash
npm test                 # Node 22 以降と gcc・g++・gdb が必要
npm run coverage:check   # 同じテストを、src/ のどの行が通ったかの計測つきで流し、理由（tests/coverage-allowlist.json）のない抜けを一覧にする
npm run test:dom         # 画面の回帰テスト：最後のコミットと今の作業中のソースで、全サンプル × 全タブの表示を比べる
npm run mutation:check   # わざと壊す確認（mutation）：わざとエンジンやハーネスを壊して、テストが見つけるかを確かめる（手で選んだ壊し方）
```

| テスト | 内容 |
|---|---|
| `tests/oracle.test.js` | 本物の `gcc`（`-std=c17 -O0`）・`g++`（`-std=c++17 -O0`）と、出力・終了コードを比べる |
| `tests/line-state.test.js` | 本物を `gdb` でステップ実行し（`tests/tools/trace_states.py`）、変数の状態の変化の列を比べる |
| `tests/compile-errors.test.js` | 構文エラー・コンパイルエラーの最初の行と `gcc`・`g++` の文面を比べる（`tests/structure.test.js` は、正しいプログラムを誤りとしないこと） |
| `tests/precedence.test.js`・`tests/sequence.test.js` | 乱数で作った大量の式を本物と比べる（演算子の優先順位・評価の順序の警告） |
| `tests/format.test.js` | `printf` の書式を約 3,000 通りの指定で glibc と比べる |
| `tests/notices.test.js` | 「注意」を `gcc`・`g++` の警告と比べる |
| `tests/ub.test.js` | 未定義動作を見つけて止まること（本物とは比べない） |
| `tests/cpp.test.js` | C++ のまだ対応していない書き方を「まだ対応していません」で止めること、`cerr` |
| `tests/messages-en.test.js` | エラーメッセージの英語表示に日本語が残らないこと |
| `tests/adr-examples.test.js`・`tests/value-model.test.js` | 設計の決定（ADR）の利用者に見える例、画面への値の見せ方 |
| `tests/library.test.js` | インタープリター単体の配布物を Node とブラウザで import して、約束した API・値の JSON の形・CLI・扱えないものの例を確かめる |
| `tests/ui-memory.test.js`・`tests/manual.test.js` | 画面の矢印の元と先（ブラウザで開く）、マニュアルの画像・リンク |

## ドキュメント

- [開発計画書](docs/development-plan.md)（フェーズの状況）、各フェーズの報告書（`docs/phase0-report.md`〜）
- 設計の決定：[docs/adr/](docs/adr/)
- インタープリター単体（ライブラリ・CLI）：[docs/library.md](docs/library.md)（[ADR-028](docs/adr/ADR-028-interpreter-library.md)）
- ハーネス（ルールを強制する仕組み）：[docs/harness/](docs/harness/README.md)

## ライセンス

[MIT](LICENSE)
