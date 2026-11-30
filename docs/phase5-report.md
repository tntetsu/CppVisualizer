# Phase 5（C++）報告書（2026-11-30）

[開発計画書](development-plan.md) 4 節 Phase 5 の結果。C のエンジンに C++ を足し（ADR-009）、C++ 版のサイト（`…/CppVisualizer/`）のサンプル・マニュアル・公開の準備をそろえた。4 つに分けて進めた：5a（土台）、5b（クラス）、5c（`vector`・`map`・例外）、5d（サンプル・マニュアル・公開）。

## 1. 結論

**完了条件（本物の `g++` との比較テストがすべて通る）を満たした。** C++ 版の公開（GitHub Pages）は、利用者の確認を取ってから手動で行う（5 節）。

| 項目 | 結果 |
|---|---|
| エンジン | C と同じ 1 つの評価器に `lang: 'cpp'` を通した（ADR-009）。参照・多重定義・`new`/`delete`・`cout`/`cin`・`string`・範囲 `for`・`auto`・クラス・デストラクタの時期・`vector`・`map`・例外・`<algorithm>` |
| 本物との比較 | `tests/cpp-cases/` の 17 本と C++ のサンプル 30 本を、`g++ -std=c++17 -O0` の出力・`gdb` で取り出した変数の状態の変化と比べ、すべて一致。コンパイルエラーの文面 26 本（`tests/cpp-compile-errors/`）、注意を `g++ -Wall` の警告と比べた |
| 言語プロファイル | `src/lang/cpp.js`。値の見せ方・ビューの設定は C と同じで、違いは C++ として動かすこと・`nullptr` の書き方・入力欄の説明（`cin`）・色分けのキーワード |
| サンプル | 30 本（2 節） |
| マニュアル | 日本語・英語（`manual/cpp/`）、スクリーンショット 22 枚 × 2 言語（3 節） |
| サイト | C++ 版をサイトの直下に、C 版は `c/` のまま（4 節） |
| 画面の確認 | C 版 25 本・C++ 版 30 本 × 全 12 タブでブラウザのエラー 0 件（`node scripts/capture-spike.mjs`） |
| 画面（JSVisualizer）・共通コア | 変えていない（タグは `multilang-2026.11.30.2` のまま） |

## 2. サンプル

`samples/cpp/samples.json`。すべて本物の `g++` と出力・変数の状態の変化（gdb）を比べている（`tests/oracle.test.js`・`tests/line-state.test.js`）。

| 分類 | サンプル | 備考 |
|---|---|---|
| 探索・ソート・数学・データ構造・学習課題 | C 版と同じ番号の 20 本（01〜14・18〜23） | C 版を C++ の書き方に写したもの：配列は `vector`、出力は `cout`、配列を受け取る関数は `vector<int> &`、`malloc`/`free` は `new`/`delete`、`NULL` は `nullptr`。学習課題の問い（Task 1 のバグも）は C 版と同じ |
| C++ | `30_references`〜`39_overload` の 10 本 | 参照とポインタ、`string`、`new`/`delete`、クラス、`cin`、`vector`、`map`、例外、コンストラクタとデストラクタ、多重定義 |

5a〜5c の間に置いていた確認用のサンプル（`40_references`〜`49_exceptions`）は、上の 30 本に入れ替えた。中身は `tests/cpp-cases/` に同じ機能のテストがある。

## 3. マニュアル

C 版のマニュアル（`manual/c/`）を写して、C++ 版（`manual/cpp/manual.html`・`manual.en.html`）を作った。画面の使い方の節は共通で、次を C++ 用にした。

- 使える C++ の範囲（前処理・型・文・式・関数・クラス・標準ライブラリ・まだ使えないもの）。C の書き方は C 版のマニュアルの表を見るように案内した
- 本物の C++ と違うところ（アドレスの数・`time(nullptr)`・引数の評価の順・`vector`・`map`・`string` の中の作りは見せないこと）
- `cin` を使うとき（`cin >> x`・`getline`・`while (cin >> x)`・入力が空のとき）
- エラー：Compile Error（多重定義に合う関数がない・`private`）、Runtime Error（`vector` の範囲の外・`delete` したあとの領域・`new[]` と `delete` の取り違え・`nullptr`・捕まえなかった例外）
- 値の書き方：ポインタ（`nullptr`）・参照・`string`・`map`・クラス。`vector` の値渡しと参照渡し、メンバー関数の `this`
- メモリのビューの画像を 1 枚足した（`view-memory-class.png`。メンバー関数の `this` が呼び出したオブジェクトを指す）

C 版のマニュアルにも、C++ 版へ案内する一文を足した（C++ 版にも C 版への案内がある）。

スクリーンショットは `node scripts/capture-manual-screenshots.mjs cpp` で撮り直せる（引数なしで C 版・C++ 版の両方）。撮る場面はスクリプトの中の表（サイトごとのサンプルと「人」のステップの数）にまとめた。

**ハーネス**：マニュアルの形のテスト（`tests/manual.test.js`）を、C 版・C++ 版の両方を調べるようにした。サイトの中の別のページへのリンク（`c/`・`c/manual.html`・`../`）の行き先が、ビルドが作るページであることも調べる（リンクを書き違えると失敗することを確かめた）。

## 4. サイトと公開の準備

- **サイトの形**：C++ 版を `…/CppVisualizer/`（`web/`）に、C 版を `…/CppVisualizer/c/`（`web/c/`）に置く。Phase 4 で直下に置いていた C 版への案内のページはやめた（`scripts/build.mjs`）
- **画面の回帰テスト**：`npm run test:dom` が C++ 版のサンプルも比べるようにした（比べる相手のビルドから、サイトごとのサンプルと開く場所を読む。C++ 版を cpp/ から直下に移しても、同じ名前のサンプルを比べられる）。5d ではサンプルを入れ替えたので、C++ 版は「新しいサンプル」として比べていない（次のコミットから比べる）
- **確認の道具**：`scripts/capture-spike.mjs`（全サンプル × 全タブのブラウザのエラー）と `scripts/shot.mjs`・`scripts/lib/c-page.mjs` が C++ 版をサイトの直下で開くようにした。`scripts/run.mjs` は拡張子が `.cpp` なら C++ として動かす
- **CI**：変えていない。手動で実行したときに `web/` を作り直して公開するので、C++ 版と C 版が一緒に公開される

## 5. 5d で見つけて直したこと

- **継承を黙って読み飛ばしていた**：`class B : public A { … }` の `: public A` を読み飛ばし、`A` のフィールドが `B` になかった（`b.x` が「メンバーがありません」になる）。継承・`virtual`・`friend`・演算子の多重定義・テンプレートの定義・ラムダ式・名前空間の定義を、変換の前に「〜はまだ対応していません」で止めるようにした（これまでは紛らわしい構文エラーになっていた。ADR-009 の追記 5d 例 13、`tests/cpp.test.js`）
- **C++ 版で、どこも指さないポインタを `NULL` と書いていた**：値の見せ方を言語ごとに作るようにし（`makeValueModel`）、C++ 版では `nullptr` と書く（ADR-009 の追記 5d 例 12）

- **long の配列・構造体が、いつも「変わった」ように見えていた**（C 版にもあった）：画面は値が変わったかを `JSON.stringify` で比べ、JSON にできない値（long の BigInt）は変わったとみなす。言語プロファイルで BigInt を JSON にできるようにした（例 14）。C++ のサンプルのトレースの値も JSON にできることを調べるようにした（`tests/value-model.test.js`。これで見つけた）

どれも、直す前のコードでテストが失敗することを確かめ、わざと壊す確認（mutation。`npm run mutation:check`）にも足した（44 通り。下の HAR-017 の 1 通りを含む）。

**ハーネス（HAR-017）**：test:dom を C++ 版に広げたあと、`npm run test:dom | tail` が終わらなかった。比べる処理は 3 分ほどで終わっていたが、配信のサーバー（esbuild）を止めずに抜けていたため、残った esbuild のプロセスがポートとパイプを握っていた。画面の比較の 3 つの道具（`capture-dom.mjs`・`site-dom-compare.mjs`・`js-dom-compare.mjs`）が抜ける前にサーバーを止めるようにし、`esbuild.context` を使うスクリプトが `dispose` することをテストで調べる。

## 6. 公開

C++ 版の公開は、**利用者の確認を取ってから**、ワークフローを手動で実行して行う（Phase 4 と同じ）。公開すると、サイトの直下が C 版への案内から C++ 版に変わる。

## 追記（2026-11-30）：公開

利用者の確認を取って main を push し、ワークフローを手動で実行した（テスト・公開とも成功）。https://tntetsu.github.io/CppVisualizer/ が C++ 版になり、C 版は https://tntetsu.github.io/CppVisualizer/c/ のまま。公開したサイトで C++ 版のサンプル 3 本（クラス・`map`・連結リスト）と C 版 1 本を最後まで実行し、ブラウザのエラー 0 件を確かめた。

## 7. 残った課題

- C++ のまだ扱わない書き方：継承・`virtual`、演算子の多重定義、テンプレートの定義、ラムダ式、イテレータを使う書き方（`insert`・`find`）、`set` などほかのコンテナ、`static` のメンバー、参照を返す関数、自分の例外のクラス。授業で使う範囲を見てから足す
- C の `qsort`（関数へのポインタ）は、C++ の関数を値として渡す仕組み（ラムダ式・`sort` の比べ方の関数）とまとめて考える
- 台帳の「まだ」の項目：XR-001（作業ブランチを main へ。学期後）、XR-003（文字列リテラルの欄）、XR-006（HEAP の箱の番号）、XR-007（構造体の配列のマス）。C++ 版でも同じように見える（連結リストの箱の番号が確保した順でない、など）

## 8. 再現方法

```bash
npm test                                          # 全テスト（gcc・g++・gdb が必要）
node scripts/capture-spike.mjs <出力先>           # C 版 25 本・C++ 版 30 本 × 全タブのスクリーンショットとブラウザのエラー
node scripts/capture-manual-screenshots.mjs cpp   # C++ 版のマニュアルの画像を撮り直す
node scripts/build.mjs --serve                    # http://127.0.0.1:8125/（C++ 版）・/c/（C 版）
node scripts/run.mjs samples/cpp/33_class.cpp     # エンジンだけで C++ を実行
```
