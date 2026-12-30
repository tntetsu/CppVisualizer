# ADR-052：出力の書式（`<iomanip>` と操作子）と文字列のストリーム（`<sstream>`）

- 状態：決定（2026-12-29。台帳 XR-075 で田中さんが「対応する」と決めた。どこまで扱うかと、ビューでの見せ方は、依頼「先に ADR で決めてください」に従ってここで決めた。★1〜★4 は勧める案 a で作った。2026-12-31 に田中さんが、★1〜★4 は案 a のままでよいと確かめた）
- 背景：開発に使っていない題材 300 課題の評価（台帳 XR-075）で、C++ は `<iomanip>` が 18 本、`<sstream>` が 10 本、「まだ対応していません」で止まった（C++ の未対応でいちばん多い）。どちらも、授業（表をそろえて出す・1 行を単語に分ける）でも開発でもよく使う

## 本物（g++ 13.3・libstdc++）で確かめたこと

| プログラム | 本物 |
|---|---|
| `cout << setw(5) << 42 << 42` | `   4242`。**幅は次の 1 回だけ**に効く |
| `cout << setw(5) << endl << 7` | 改行のあとに `    7`。`endl` は幅を使わない |
| `setfill('*')`・`fixed`・`setprecision(2)`・`left`・`hex`・`boolalpha` など | **変えるまで効き続ける** |
| `cout` に `setprecision(3)` を書いたあとの `cerr << 3.14159` | `3.14159`。状態はストリームごと |
| `fixed << setprecision(2) << 3.14159` | `3.14`。`scientific` は `3.14e+00`、どちらも書かなければ有効数字（`%g` と同じ） |
| `hex << -1`（`int`） | `ffffffff`（符号なしとして書く）。`showbase` は `0xff`（0 は `0`）、`uppercase` は `0XFF` |
| `internal << setfill('0') << setw(8) << showbase << hex << 255` | `0x0000ff`（符号・`0x` のあとを埋める） |
| `setw(2) << "long"` | `long`（幅より長いものは切らない） |
| `setw(-3)`・`setprecision(-1)` | 幅なし・精度 6 と同じ |
| `stringstream ss("12 3.5 word rest of"); ss >> a >> d >> w;` | `cin` と同じ読み方。読む位置は書く位置と別 |
| 最後まで読んだあと（`eof()` が真）の `ss >> a` | 読めず `fail()` も真になる。`a` は変わらない |
| `istringstream("12") >> n` | 読める。数の途中で終わりに着くので `eof()` は真、`fail()` は偽 |
| `istringstream("abc") >> n` | `n` は 0、`fail()` が真 |
| `getline(ss, tok, ',')` で `"7,8,,9"` | `7`・`8`・空・`9` |
| `stringstream s("abc"); s << "X";` | `Xbc`（文字列を渡して作ると、書く位置は先頭） |
| 最後まで読んで `eof()` が真のストリームに `<<` | 何も書かれない（状態も変わらない）。`clear()` のあとなら書ける |
| `ss.clear(); ss.str("");` | 状態と中身を空に戻す、よくある使い回し |
| ストリームの写し（`stringstream b = a;`・値で渡す） | エラー（写せない） |

## 決めたこと

### ★1 書式の操作子とメソッドの範囲（案 a）

- **案 a（決定）**：下の表のもの。入門書と実務でふつうに使う「幅・埋める文字・寄せ・小数の桁・基数・真偽の書き方」をひととおり
- 案 b：`setw`・`setfill`・`setprecision`・`fixed`・`left`・`right` だけ（評価で止まった多くはこれで通るが、`hex`・`boolalpha`・`scientific` で止まるものが残る）

| 種類 | 扱う | 効き方 |
|---|---|---|
| `<iomanip>` | `setw(n)` | 次の 1 回の出力だけ |
| `<iomanip>` | `setfill(c)`・`setprecision(n)` | 続く |
| `<iostream>` だけで使える操作子 | `fixed`・`scientific`・`defaultfloat`、`left`・`right`・`internal`、`hex`・`dec`・`oct`、`boolalpha`・`noboolalpha`、`showpoint`・`noshowpoint`、`showpos`・`noshowpos`、`showbase`・`noshowbase`、`uppercase`・`nouppercase`、`flush`（何もしない）、`endl`（今までどおり） | 続く |
| メソッド | `os.precision()`・`os.precision(n)`・`os.width()`・`os.width(n)`・`os.fill()`・`os.fill(c)`（引数つきは前の値を返す） | `width` は次の 1 回だけ、ほかは続く |

- 書式の状態は、ストリームごと（`cout`・`cerr`・文字列のストリーム 1 つずつ）に持つ
- 操作子は出力のストリームにだけ書ける。入力の操作子（`cin >> hex`・`ws`・`noskipws`・`cin >> setw(n)`）は「まだ対応していません」
- まだ扱わないもの（「まだ対応していません」と言う）：`setbase`・`setiosflags`・`resetiosflags`・`quoted`・`put_time`・`get_time`・`put_money`・`get_money`・`hexfloat`・`unitbuf`、`os.setf(…)`・`os.unsetf(…)`・`os.flags(…)`、`ios::fixed` などのフラグの名前、`printf` の書式とは別の `std::format`

### ★2 文字列のストリームの範囲（案 a）

- **案 a（決定）**：`stringstream`・`ostringstream`・`istringstream` の、局所変数・大域の変数と、参照の引数（`ostream &`・`istream &`・`stringstream &` など）
- 案 b：`ostringstream`（書くだけ）だけ

| 扱う | 内容 |
|---|---|
| 作る | `stringstream ss;`・`istringstream in(s);`・`stringstream ss("1 2 3");`・`ss{s}`（文字列 1 つ。`string` か文字列リテラル） |
| 書く | `ss << 値`（`cout` と同じ書き方。上の操作子・自分で書いた `operator<<(ostream &, const T &)` も） |
| 読む | `ss >> 変数`（`cin` と同じ読み方）、`getline(ss, s)`、`getline(ss, s, ',')`（区切りの文字。`cin` でも使える） |
| 中身 | `ss.str()`（今の中身の写し）、`ss.str(s)`（中身を入れ替え、読む位置・書く位置を先頭に戻す） |
| 状態 | `ss.eof()`・`ss.fail()`・`ss.good()`・`ss.clear()`、`if (ss)`・`while (ss >> x)`・`!ss`（`cin`・`cout` でも使える） |
| 渡す | `ostream &` の引数に `ostringstream`・`stringstream`、`istream &` の引数に `istringstream`・`stringstream`（`cout`・`cin` と同じ関数を使い回せる） |

- 誤り：ストリームを写す（`stringstream b = a;`・値で渡す・代入する）のは、g++ と同じくエラーにする（値で返すのは、本物では移して返すので通る。「まだ」にした。下の「作って決めたこと」）。`istringstream` に `<<`、`ostringstream` に `>>` もエラー
- まだ扱わないもの：クラスのフィールド・`vector` の要素・`new` で作るストリーム、`std::move` で移すこと、開き方の指定（`ios::app`・`ios::ate`）、`seekg`・`tellg`・`peek`・`get`・`unget`・`ignore`・`rdbuf`・`swap`、`wstringstream`、自分で書く `operator>>(istream &, T &)`、ファイルのストリーム（`<fstream>`）

### ★3 ビューでの見せ方（案 a）

- **案 a（決定）**：画面（JSVisualizer の作業ブランチ）は変えない。文字列のストリームの変数は、変数・メモリのビューに、**中身の文字列と、次に読む位置の印 `▸`** を 1 行で見せる。状態は後ろに `(eof)`・`(fail)` と書く
  - `stringstream ss("12 34 56");` のあと：`"▸12 34 56"`
  - `ss >> a;` のあと：`"12▸ 34 56"`（読んだ所まで印が進む）
  - 最後まで読んだあと：`"12 34 56▸" (eof)`、読めなかったあと：`… (eof, fail)`
  - `ostringstream`（読めない）は印なしの `"x=5"`
- 案 b：中身（文字列）と読む位置（数）を、構造体のように 2 つの欄で見せる（画面の作業ブランチに、ストリーム用の箱を足す。ほかの言語の画面に影響しないことの確認と、新しいタグが要る）
- 案 c：変数には `stringstream` とだけ書き、中身は見せない
- 案 a を選んだ理由：1 行を単語に分ける処理で学習者がつまずくのは「どこまで読んだか」。文字列の中に印があれば、`>>` のたびに印が進むのが見える。画面を変えないので、ほかの言語に影響しない
- `cout`・`cerr` の書式の状態（今の精度・埋める文字など）は、変数ではないのでビューには出さない。式評価のビューには、操作子の値を `setw(8)`・`fixed` のように書く

### ★4 インタープリター単体（ADR-028）の値の形（案 a）

- 文字列のストリームの値の JSON：`{ "type": "stringstream", "name": 変数の名前, "text": 中身, "pos": 読む位置（読めないストリームは null）, "eof": 真偽, "fail": 真偽 }`。`repr` は画面と同じ文字列。操作子は今までの `{ "type": "manipulator", "name": "setw(8)" }`

## 利用者に見える例（tests/adr-examples.test.js の ADR-052 例 1〜5。直す前のコードで 5 つとも落ちることを確かめた）

1. `cout << setw(5) << 42 << 42 << endl;` は `   4242` と出る（幅は 1 回だけ）
2. `cout << fixed << setprecision(2) << 3.14159 << " " << 2.0 << endl;` は `3.14 2.00` と出る（効き続ける）
3. `stringstream ss("12 34 56"); ss >> a;` のあと、変数のビューの `ss` は `"12▸ 34 56"` と表示される
4. `while (ss >> x)` で最後まで読むと、`ss` は `"12 34 56▸" (eof, fail)` と表示され、ループが終わる
5. `stringstream b = a;` は、g++ と同じ「写せない」というエラーで止まる

## 確かめ方

- 題材 `tests/cpp-cases/71_iomanip.cpp`・`72_sstream.cpp` を、本物と出力（`tests/oracle.test.js`）・変数の変化（`tests/line-state.test.js`）で比べる。`setw` が 1 回だけで、`setprecision`・`fixed`・`setfill` が効き続けることも題材に入れる
- `tests/iomanip.test.js`：操作子の組み合わせ（幅・埋める文字・寄せ・基数・小数の書き方・精度）と値を乱数で作った数百行を、1 つのプログラムにして g++ と行ごとに比べる（`printf` の `tests/format.test.js` と同じ考え方）
- 誤り・まだ扱わないもの：`tests/cpp-compile-errors/`・`tests/unsupported/`

## 作って決めたこと・分かったこと

- **`setw` のほかは本当に効き続ける**ことを、乱数のテスト（`tests/iomanip.test.js`。750 行）が、行をまたいで状態を持ち越す形で比べている。`cout` と `ostringstream` を交ぜるので、書式の状態がストリームごとであることも比べる
- **比較の結果は `bool`**：`cout << boolalpha << (n > 50)` は `false` と書く。エンジンは比較・`&&`・`||`・`!` の結果を `int` として持っているので、書くときにだけ `bool` として扱う（`boolalpha` がなければ、どちらでも `1`・`0` で同じ）
- **16 進・8 進の負の数**は、同じ大きさの符号なしの数として書く（`hex << -1` は `ffffffff`）。`showpos` は 10 進にだけ効く。`showbase` は 0 には付かない。`internal` は符号・`0x` と数の間を埋める（どれも libstdc++ と同じ）
- **最後まで読んだストリームには書けない**：`ss >> x` で終わりに着くと eof が立ち、そのあとの `ss << …` は書かれない（`clear()` のあとなら書ける）。数を読んでいる途中で終わりに着いたとき（`"12 34"` の `34`）は、読めて eof だけが立ち、次の読み取りで fail になる（libstdc++ と同じ。ビューには `(eof)` → `(eof, fail)` の順に見える）
- **`cin` も同じ作りにした**：`cin.eof()`・`cin.fail()`・`cin.good()`・`cin.clear()`・`!cin`・`getline(cin, s, ',')` が使える。`cin >> bool`（`ss >> bool`）も読める（0 は false、1 は true、ほかの数は true を入れて失敗）。既存のサンプル・題材 168 本のトレースは前と同じ（`scripts/compare-traces.mjs` で確かめた）
- **文字列を渡して作ったストリームに書くと、先頭から上書きする**（`stringstream rw("ab"); rw << "X";` の中身は `"Xb"`。libstdc++ と同じ。`ios::app`・`ios::ate` はまだ）
- **値で返す関数は「まだ対応していません」にした**（★2 の「誤り」から直した）：`stringstream make() { …; return s; }` は、本物では移して返すので通る。エンジンは移すことをまだ扱わないので、誤りではなく「まだ」と知らせる
- **`#include <sstream>` を忘れたとき**は、g++ と同じ `aggregate 'std::stringstream ss' has incomplete type and cannot be defined`（`<iostream>` が型の名前だけを知っているため）。`<iomanip>` を忘れた `setw` は `'setw' was not declared in this scope`
- **「まだ」の知らせ方**：`ios::fixed`・`ios::app` などの印、`quoted`・`setbase` など、操作子 `ws`・`skipws`・`hexfloat`、メンバー関数 `ignore`・`get`・`peek`・`setf`・`seekg` など、`stringstream` のフィールド・`vector` の要素は、どれも「まだ対応していません」と言う（`tests/unsupported/` の 10 本）
- **gdb との比べ方**：文字列のストリームの中身は libstdc++ の中の作りなので、`cout` と同じく `<stream>` として比べる（`tests/tools/trace_states.py`）。中身の見せ方は ADR の例 3・4 のテストが決める
- 一緒に直したもの：関数の中の `ostream &r = o;`・`istream &in = ss;`（型の名前として読まれず「宣言されていません」と言っていた）、文字列リテラルを整数の引数に渡したときの英語の文面（`'const char*'`。g++ と同じ）
- サンプル：はじめは足さず、題材とテストだけにした。2026-12-31 に田中さんが足すと決めたので、`samples/cpp/49_format_sstream.cpp`（iomanip / sstream (table, parse)。1 行を `istringstream` で読み、`setw`・`left`・`right`・`fixed`・`setprecision` で表にし、`ostringstream` で文字列を組み立てる）を足した。出力は g++、変数の状態は gdb と比べる（ほかのサンプルと同じ）

## 影響

- `src/engine/iostream.js`（書式の状態・文字列のストリームの読み書き）、`types.js`・`parse.js`（型とヘッダー）、`check.js`（操作子・メソッド・写しの禁止）、`interpreter.js`（実行）、`src/lang/c.js`・`src/lib/to-json.js`（見せ方と JSON）
- 画面と共通コアは変えない（見せ方は、このリポジトリの言語プロファイル `src/lang/c.js` が作る文字列だけ。このリポジトリで直す）
- 文書：`docs/library.md`・`library.en.md`、README、C++ のマニュアル、`tests/library-limits.json`、台帳 XR-075
