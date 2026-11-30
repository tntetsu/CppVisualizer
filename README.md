# CppVisualizer

> 🚀 **[Live Demo（C 版）](https://tntetsu.github.io/CppVisualizer/c/)** — GitHub Pages でホスト中

> [English README](README.en.md)

> 📖 **[使い方（利用者向けマニュアル。C 版）](manual/c/manual.html)** — 画面右上の「?」ボタンからも開けます

C と C++ のプログラムの実行過程をステップごとに可視化する、プログラミング教育用の Web アプリケーションです。C 版（**CVisualizer**）を先に作り、C++ 版をその上に足します（C++ 版は準備中）。

JavaScript 版の [JSVisualizer](https://github.com/tntetsu/JSVisualizer)・Python 版の [PyVisualizer](https://github.com/tntetsu/PyVisualizer)・Java 版の [JavaVisualizer](https://github.com/tntetsu/JavaVisualizer) と同じ画面・同じ **12 種類の可視化ビュー**で、C のプログラムを式・文・関数の呼び出しの各粒度でステップ実行できます。

![CVisualizer の実行画面](manual/c/ja/screen-run.png)

ブラウザで開くだけで使えます（C のコンパイラのインストールは要りません）。コードはすべてブラウザの中で実行され、サーバーには送られません。

---

## 特徴

### ポインタとメモリを矢印で見せる

C の学びの中心は、ポインタとメモリです。メモリのビューでは、関数ごとの変数（スタック）と、`malloc` で確保した領域（ヒープ）を分けて描き、**ポインタを、指している変数・配列の要素・箱への矢印**で示します。`swap(&x, &y)` の中の `p`・`q` から呼び出し元の `x`・`y` へ、`p = p + 2` で矢印が 2 つ先の要素へ動く様子が見えます。`free` した領域・終わった関数の変数は点線で、解放し忘れた領域はオレンジの枠で描きます。

| ポインタ（`swap`） | `malloc` の連結リスト |
|---|---|
| ![swap の中の p・q が main の x・y を指す](manual/c/ja/view-memory.png) | ![malloc で確保したノードを next でつなぐ](manual/c/ja/view-memory-heap.png) |

変数などのビューでは、ポインタを `&x`・`&a[2]`・`&s.y` のように C の式で書き、値を入れていない変数を `?` で示します。

### 未定義動作を見つけて説明する

本物の C では結果が決まらない誤り（**未定義動作**）を、まねずに、その場で見つけて止まり、説明します：配列の範囲の外、`free` したあとの領域の使用、二重解放、値を入れていない変数の読み出し、`NULL` の参照、終わった関数の変数をポインタで使うこと、`int` のあふれ、など。プログラムの終わりには、`free` し忘れた領域を知らせます。

### C 用に書いたインタプリタと、本物の gcc との比較

C のプログラムは、CVisualizer に組み込んだ C のインタプリタ（JavaScript で書いたもの）で動かします。型の大きさ（`int` 4 バイト・ポインタ 8 バイト）、整数の割り算とあふれ、`unsigned` の折り返し、`printf` の書式まで、64 ビットの Linux の `gcc` と同じに動きます。

正しさは、同じプログラムを本物の `gcc` でも実行して比べるテストで確かめています。出力だけでなく、**`gdb` で 1 行ずつ取り出した変数の状態の変化**も比べます（[テスト](#テスト)）。

### エラーと注意

構文エラー・コンパイルエラーは、日本語では初学者向けの説明を、英語では `gcc` と同じ文面を表示します。`gcc` が警告するけれど意味の決まっている書き方（`if (x = 1)`・使っていない変数など）は、実行を止めずに「注意」として知らせます。

### ステップ実行と可視化ビュー

ステップ実行（式・人・文・関数の 4 粒度 × 前後）と 12 種類のビュー（変数・実行トレース・コールスタック・ライフタイム・メモリ・式評価・置換・制御フロー・ヒートマップ・呼び出しツリー・配列・オブジェクト）は JSVisualizer と共通です。詳しくは[マニュアル](manual/c/manual.html)を見てください。

## 使える C の範囲

`int`・`long`・`short`・`char`・`unsigned`・`double`・`float`・`bool`、配列（1 次元・2 次元）、ポインタ（ポインタのポインタも）、構造体（`typedef`）、`enum`、`const`、`if`・`while`・`do`／`while`・`for`・`switch`、関数（値渡し・ポインタ渡し・配列の受け渡し・構造体の受け渡し・再帰・プロトタイプ・`static` の変数）、グローバル変数、`#include <…>`・`#define`。ライブラリは `printf`・`scanf`・`puts`・`fgets`・`sprintf`、`malloc`・`calloc`・`realloc`・`free`、`string.h`・`math.h`・`ctype.h` の主な関数、`rand`（本物と同じ列）。

まだ使えないもの：関数へのポインタ（`qsort`）、配列へのポインタ、可変長の配列、`union`、ビットフィールド、`goto`、ファイルの読み書き。

## 動かし方

兄弟ディレクトリに、共通コア（JSInterpreter の作業ブランチ `feature/interp-core`）と画面（JSVisualizer の作業ブランチ `feature/multilang`）が必要です。

```bash
git -C ../JSInterpreter worktree add ../JSInterpreter-core feature/interp-core
git -C ../JSVisualizer worktree add ../JSVisualizer-multilang feature/multilang
npm install
node scripts/build.mjs --serve   # http://127.0.0.1:8125/c/
npm run doctor                   # 開発環境の点検（gcc・gdb・兄弟の worktree・Chromium）
```

## テスト

```bash
npm test                 # Node 22 以降と gcc・gdb が必要
npm run coverage:check   # 同じテストを、src/ のどの行が通ったかの計測つきで流し、理由（tests/coverage-allowlist.json）のない抜けを一覧にする
npm run test:dom         # 画面の回帰テスト：最後のコミットと今の作業中のソースで、全サンプル × 全タブの表示を比べる
npm run mutation:check   # わざとエンジンやハーネスを壊して、テストが見つけるかを確かめる
```

| テスト | 内容 |
|---|---|
| `tests/oracle.test.js` | 本物の `gcc`（`-std=c17 -O0`）と、出力・終了コードを比べる |
| `tests/line-state.test.js` | 本物を `gdb` でステップ実行し（`tests/tools/trace_states.py`）、変数の状態の変化の列を比べる |
| `tests/compile-errors.test.js` | 構文エラー・コンパイルエラーの最初の行と `gcc` の文面を比べる（`tests/structure.test.js` は、正しいプログラムを誤りとしないこと） |
| `tests/precedence.test.js`・`tests/sequence.test.js` | 乱数で作った大量の式を本物と比べる（演算子の優先順位・評価の順序の警告） |
| `tests/format.test.js` | `printf` の書式を約 3,000 通りの指定で glibc と比べる |
| `tests/notices.test.js` | 「注意」を `gcc` の警告と比べる |
| `tests/ub.test.js` | 未定義動作を見つけて止まること（本物とは比べない） |
| `tests/messages-en.test.js` | エラーメッセージの英語表示に日本語が残らないこと |
| `tests/adr-examples.test.js`・`tests/value-model.test.js` | 設計の決定（ADR）の利用者に見える例、画面への値の見せ方 |
| `tests/ui-memory.test.js`・`tests/manual.test.js` | 画面の矢印の元と先（ブラウザで開く）、マニュアルの画像・リンク |

## ドキュメント

- [開発計画書](docs/development-plan.md)（フェーズの状況）、各フェーズの報告書（`docs/phase0-report.md`〜）
- 設計の決定：[docs/adr/](docs/adr/)
- ハーネス（ルールを強制する仕組み）：[docs/harness/](docs/harness/README.md)

## ライセンス

[MIT](LICENSE)
