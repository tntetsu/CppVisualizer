# 引継ぎの履歴

[handoff.md](handoff.md)（今の状態だけ）から移した、過去のセッションの引継ぎ。新しいものが上。**ここに書いた「次にやること」は、その時点のもので、今の手順ではない**（今の手順は handoff.md）。経緯を調べるとき・JavaVisualizer の対応表（下の 3 節）を見るときに読む。

## 0'. 引継ぎの「今の状態」から移した項目（2026-12-13。80 行に収めるため。どれも済み）

- **HAR-032（2026-12-02）**：ADR-016 を push したあと、agentic-coding-notes を `git log … && git push` の 1 つのコマンドで push し、GoVisualizer のセッションのまだ push していなかったコミット `ee30508`（XR-019 の書き足し）まで push した（自分の `d8c97b1` は別のセッションが push 済みだった）。利用者に伝えた。`command-guard.py` が共有のリポジトリの push をほかのコマンドとつなぐと止め、push だけなら出ていくコミットを見せて確かめる。テスト・わざと壊す確認 1 通り（全体 82 通りすべてを見つけた）・CLAUDE.md に 1 文。コミット `b7d15b4`・push 済み（CI 成功）
- **ADR-016・HAR-032 は公開済み**（2026-12-02、利用者の依頼。手動の実行 46777540400 成功）。公開したサイトで確かめた：C 版 `sum(500)` が 3.1 秒で最後まで動き正しい出力・`sum(1000)` は 6.5 秒で上限の説明（日本語）・C++ 版（英語表示）`sum(500)` も動く。ブラウザのエラーは 0 件。この書き足しは未コミット（HAR-028 のとおり次の作業と一緒に出す）
- **台帳 XR-019（利用者の依頼）＝ ADR-017 は済み**：記録の写しを、書き込みを数えて使い回す（GoVisualizer の `write-tracking.js` を写し、C で 3 つ足した：`static` のスコープ・書き込みのない物の写しの使い回し `CachingSeen`・写していない箱への書き込み）。sum(998) 3.7 秒 → 0.1〜0.3 秒、止まらない再帰 0.3 秒・11 MB、連結リスト 1,000 個 110 秒 → 11.5 秒。`tests/write-tracking.test.js`（追跡あり・なしの比較 111 本＋22 の形）・ADR-017 例 1（直す前に失敗を確かめた）・わざと壊す確認 6 通り。途中で直したこと：ラムダ式のノードへの書き足しの知らせ忘れ・`TrackedMap` のフィールドで JSON が循環。`test:dom` は違いなし。マニュアル 4 つの「1,000 段で数秒」を消し、反映済みの印を ADR-017 に。台帳 XR-019 に CppVisualizer の側を書いてコミット（`77d8f24`）。**この push は PyVisualizer のセッションが行う**（利用者。こちらからは agentic-coding-notes を push しない）。呼び出しの深さの上限を 3,000 段に上げて公開（`21df436`、手動の実行 46801387746）したところ、止まらない再帰のあと画面の呼び出しツリー（JSVisualizer の `trace-builder.js` の `#computeCost`）が JS のスタックを使い切った。**利用者の判断で 1,000 段に戻して公開し直した**（`64a7a14`、push・公開済み、CI・手動の実行 46807812646 とも成功。ゲート：全テスト 1069 件・coverage:check・test:dom 違いなし・わざと壊す確認 89 通り）。公開したサイトで確かめた：止まらない再帰が C 版・C++ 版とも 0.4 秒で上限の説明を出し、最後まで進めて全タブを開いてもブラウザのエラー 0 件。`sum(998)` は 0.3 秒で正しい出力。この書き足しは未コミット（HAR-028）。**利用者の判断（2026-12-02）：上限は 1,000 段のまま。XR-021（画面の再帰）は、別途、共通モジュール化のときにその作りで直す**（台帳 XR-021 に記録：コミット `fa0f27b`、push は PyVisualizer のセッション）。HAR-033（`tests/ui-deep-recursion.test.js`：上限の深さで画面を最後まで進め全タブでエラーなし）、台帳 XR-021（画面を直したら 3,000 段に上げる。GoVisualizer にも同じ不具合がありそう。agentic-coding-notes にコミット済み・push は PyVisualizer のセッション）。ゲート：全テスト 1068 件・`coverage:check`・`test:dom`（違いなし）・わざと壊す確認 88 通り。コミット・push・公開（利用者の依頼）

## 0'. Phase 8 を終えたとき（2026-11-30）

**Phase 8（参照を返す関数）は済み**（[phase8-report.md](phase8-report.md)、ADR-013）。呼び出しの結果が参照なら `e.refReturn`（check.js の `callResult`）。実行は、値が要る所で `refValue`、場所が要る所で `addrOf` が返した参照の場所を使う。比べる道具は、同じ行から次の関数を呼ぶとき、戻った所で記録しない（`callsAgainOnLine`）。マニュアルの日本語版・英語版のコードの並びをテストが比べる（HAR-019）。push・公開は利用者の確認を取ってから。

### そのときの状態（その後 push・公開した）

- main のコミット `10c8f19`（Phase 8）は **まだ push していない・公開していない**（引継ぎを書いたコミットと合わせて、`git status -sb` で `ahead 2`）。それより前（Phase 7・紛らわしい構文エラーの直しまで）は push・公開済み
- コミットの前のゲートはすべて通した：全テスト 996 件、`npm run coverage:check`（抜けは理由を登録した 30 行だけ）、`npm run test:dom`（59 本・4189 件すべて同じ）、`npm run mutation:check`（61 通りすべて見つけた）
- 作業ツリーはきれい。台帳（`../agentic-coding-notes`）にも push していない変更はない（Phase 7 のときに push 済み）
- 公開中の C++ 版の日本語マニュアルには、「まだ使えないもの」に「演算子の多重定義」が残っている（HAR-019。`10c8f19` で直した。公開すると直る）

### 次のセッションの最初にやること（Phase 8 のあと。1・2 の前半は済み）

1. **push・公開の確認**：利用者に「Phase 8（`10c8f19`）を push・公開してよいか」を聞く。許可が出たら、`git push origin main` → `gh workflow run ci.yml`（手動の実行だけが GitHub Pages に公開する）→ `gh run watch` でテスト・公開の両方の成功を確かめる → 公開したサイト（https://tntetsu.github.io/CppVisualizer/ ）で参照を返す関数を使うプログラム（`tests/cpp-cases/25_ref_return.cpp` の中身など）を最後まで実行し、ブラウザのエラー 0 件と、日本語マニュアルの直りを確かめる → phase8-report に「追記：公開」を書いてコミット（phase7-report の追記と同じ形）
2. 残った課題（phase8-report 4 節）：式評価のビューで `first(v) += 5` の呼び出しの結果の行が出ない／`operator()`（関数オブジェクト。gdb の道具はいまラムダ式と見なしている）・型変換の演算子
3. 台帳の「まだ」の項目（XR-001・003・006・007・008）。どれも直す先が JSVisualizer の作業ブランチで、その場で決めない（利用者に聞く）

## 0'. Phase 7 を終えたとき（2026-11-30）

**Phase 7 は済み**（[phase7-report.md](phase7-report.md)、ADR-011・ADR-012）。7c（演算子の多重定義）：`operatorCall`（check.js）が、クラスのオブジェクトのある演算子を演算子の関数の呼び出し（`e.opCall`）にする。`ostream &` を返す関数だけは参照を返せる。`operator<` で比べ方の関数を渡さない `sort`。push・公開は利用者の確認を取ってから。

### 次のセッションの最初にやること（Phase 7 のあと）

1. 残った課題（phase7-report 5 節。Phase 7 と紛らわしい構文エラーの直しは 2026-11-30 に push・公開した）：参照を返す関数（`operator+=`・`operator[]`・`operator=`）。メンバーの初期値・空の `{ }`・初期化つきのキャプチャの紛らわしい構文エラーは直した（ADR-011 の追記）
2. 台帳の「まだ」の項目（XR-001・003・006・007・008）

## 0'. Phase 7b を終えたとき（2026-11-30）

7a（継承）・7b（仮想関数）は済み（ADR-011）。

- 7a：`public` の単一継承。フィールドは基底クラスのものを先頭に平らに並べ（各フィールドに宣言したクラス `owner`）、自分のフィールドは g++ と同じ位置（単純でない基底クラスの詰め物の所）から。`protected`、`: Animal(…)`、`Animal::speak()`（`qualifier` の付いた名前）、派生 → 基底の変換
- 7b：クラスごとの仮想関数の表（`st.vtable`）。呼び分けはオブジェクトの実際の型（`__c.dyn`。コンストラクタ・デストラクタの途中はそのクラス）。仮想関数のあるクラスは先頭に 8 バイト。純粋仮想関数・抽象クラス・`override` の確かめ・仮想デストラクタのない `delete` は止める
- gdb の道具：基底クラスのフィールドを平らに並べ、`_vptr` を外す。基底クラスの参照は参照の型のフィールドだけ比べる
- 台帳に一覧を足した（`../agentic-coding-notes/cross-repo/index.mjs`。項目を足したら流す。`tests/docs.test.js` が古さを調べる）。XR-008（基底クラスのフィールドの区別）を足した
- 7c の計画（済み）：`operator+`・`==`・`<`（`sort` の既定の比べ方にも）・`<<`（`cout << obj`）・`+=`・単項の `-`・`[]`。メンバーと非メンバー。gdb の関数名は `Vec::operator+`・`operator<<`（`fname` は ( の前で切るので `operator<<` になる。`operator()` はラムダ式と見なしているので、関数呼び出しの演算子はまだ扱わない）

## 0'. Phase 6 を終えたとき（2026-11-30）

**Phase 6（関数を値として渡す）は済み**（[phase6-report.md](phase6-report.md)、ADR-010 とその追記）。6a・6b とも本物の gcc・g++・gdb と一致。

- 6b：`sort(first, last, 比べ方)`（libstdc++ 13 の `std::sort` を `src/engine/stdsort.js` に写した。`tests/stdsort.test.js` が本物と比べる順を照らし合わせる）、ラムダ式（`[x]`・`[&x]`・`[=]`・`[&]`・`-> 型`。値は `lambda#N`）。サンプル `samples/cpp/40_sort_lambda.cpp`
- gdb の道具：ラムダ式の本体の最初の行にブレークポイント、名前は `lambda` にそろえる、`__closure`・クロージャの変数・`~<lambda>` は比べない
- 6a・6b は 2026-11-30 に push し、公開した（利用者の確認を取って、ワークフローを手動で実行。テスト・公開とも成功。公開したサイトで新しいサンプルの実行とブラウザのエラー 0 件を確かめた）

### 次のセッションの最初にやること（Phase 6 のあと）

1. 残った課題（phase6-report 6 節）：クラスの中のメンバーの初期値（`int v = 1;`）、`mutable`・ジェネリックラムダ、範囲 `for` の構造体の参照の書き方
2. 継承・`virtual`・演算子の多重定義（授業で使う範囲を見てから）
3. 台帳の「まだ」の項目（XR-001・003・006・007）

## 0'. Phase 6a を終えたとき（2026-11-30）

**Phase 6（関数を値として渡す）を始めた**。6a（C）は済み（ADR-010）、次は 6b（C++）。

- 6a：関数へのポインタ（宣言・`typedef`・配列・フィールド・引数・戻り値・`(*f)(…)`）、`qsort`・`bsearch`（glibc 2.39 と同じ順・同じ時期に要素を動かす）、名前のない引数のプロトタイプ（`int f(int *);`）、C++ の多重定義した関数の名前を型で選ぶ。サンプル `samples/c/35_qsort.c`
- 値の形：関数へのポインタの値は `CFnPtr`（呼び出し先の値 `JSFunction` と別。画面が `JSFunction` を変数の列から外すため）
- gdb の道具：値として使われる関数にブレークポイントを置き、ライブラリの中から呼ばれた所で止まって新しい呼び出しとして数える（`trace_states.py`）
- ハーネス：本物と比べるケースに、引数の中で 2 つの関数を呼ぶ式を 2 度書いた → `tests/eval-order.test.js`（HAR-018）。test:dom が C++ 版も比べるようになった
- **6b でやること**：`sort(v.begin(), v.end(), cmp)`（関数の名前）とラムダ式（キャプチャなし・`[=]`・`[&]`・`[x]`・`[&x]`、`auto f = [](int x) { … }`）。libstdc++ 13 の `std::sort`（introsort：`__introsort_loop`・3 つの中央の軸・`__unguarded_partition`・16 個以下の `__insertion_sort`・`__final_insertion_sort`・深さの限度で `__partial_sort`）を写す。比べ方の関数の中で止まったとき、vector の途中の中身（`__unguarded_linear_insert` の「穴」を含む）が本物と同じになるように。gdb ではラムダ式の関数の名前（`main()::{lambda(int, int)#1}::operator()`）を合わせる必要がある

## 0'. Phase 5 を終えたとき（2026-11-30）

**Phase 5（C++）は済み**（[phase5-report.md](phase5-report.md)、ADR-009 とその追記 5a〜5d）。C++ 版のサイトはサイトの直下（`web/`）、C 版は `web/c/`。

- 5d で：C++ のサンプル 30 本（C 版を写した 20 本＋ C++ の機能の 10 本）、マニュアル（`manual/cpp/`。画像は `node scripts/capture-manual-screenshots.mjs cpp`）、README、全サンプル × 全タブのブラウザのエラー 0 件（`node scripts/capture-spike.mjs` が C++ 版も見る）
- 5d で直したこと：継承などを黙って読み飛ばしていた（変換の前に「まだ対応していません」で止める）、C++ 版の空のポインタを `nullptr` と書く、long の配列がいつも「変わった」に見えていた（BigInt を JSON にできるように）。ADR-009 の追記 5d の例 12〜14
- 道具：`npm run test:dom` が C++ 版も比べる（`--only cpp:33_class`）。`node scripts/run.mjs x.cpp` は C++ として動かす。マニュアルのテストは両方のサイトを見る
- **C++ 版は 2026-11-30 に公開した**（利用者の確認を取って、ワークフローを手動で実行。テスト・公開とも成功）：https://tntetsu.github.io/CppVisualizer/ （C 版は …/c/）

### 次のセッションの最初にやること

1. 残った課題（phase5-report 7 節）：継承・`virtual`・演算子の多重定義・テンプレート・ラムダ式・イテレータ、C の `qsort`。授業で使う範囲を見てから
2. 台帳の「まだ」の項目（XR-001・003・006・007）

## 0'. Phase 5a〜5c の途中（2026-11-30）

**Phase 5（C++）を始めた**（ADR-009）。進め方は 5a（土台）・5b（クラス）・5c（`vector`・`map`・例外）・5d（アプリ）。C の `qsort` は後回し（C++ の関数を値として渡す仕組みとまとめる。利用者の了承済み）。

- 5a の前半は済み：言語の切り替え（`lang: 'cpp'`）、`using namespace std;`・`std::`、`cout`/`cin`/`cerr`/`endl`（`src/engine/iostream.js`）、参照（`CRef`）、多重定義（引数の型を含めた鍵）、`new`/`delete`（ASan の文面の組の違い）、`struct` の名前だけで型、`void *` の暗黙の変換はエラー、`'a'` は `char`
- 本物との比較：`tests/cpp-cases/*.cpp`（出力・`g++`）、`tests/cpp-compile-errors/*.cpp`（エラーの行と文面）、`tests/line-state.test.js`（`g++` + `gdb`。C++ の関数名の `(…)` を外して比べる）、`tests/notices.test.js`（`g++ -Wall`）
- C++ 版のサイトは、作っている間は `web/cpp/`（`scripts/build.mjs` の `SITES`）。撮影は `node scripts/shot.mjs <サンプル|x.cpp> --cpp`。サイトの直下は C 版への案内のまま（5d で C++ 版にする）
- 5a の後半も済み：`std::string`（値の型 `CppString`。`s[i]`・メソッド・`+`・比べる・`getline`・`to_string`・`stoi`）、範囲 `for`（`ForOfStatement`・各回の `RangeCheck` と `LoopBinding`）、`auto`
- C++ のサンプル（作っている間）：`samples/cpp/40〜44`。5d で JS 版の 21 本に対応するものをそろえる
- 5b（クラス）も済み（ADR-009 の追記 5b）：メンバー関数（`Counter::add`。`this`）・`public`/`private`・コンストラクタ（初期化リスト・委譲・多重定義・既定値）・デストラクタ（ブロック・関数の終わり・一時的なオブジェクト・`delete`・グローバル・NRVO）。`tests/cpp-cases/11〜13` が g++ の出力と g++ + gdb の変数の状態に一致
- gdb との比較の道具に足したこと（`tests/tools/trace_states.py`・`state-changes.js`）：C++ の関数名の `(…)`・`[abi:cxx11]` を外す、作りかけ（宣言の行の途中で値のない）変数を外す、コンパイラが作った関数（関数の行がクラスの頭の行）に入らない、同じ関数の続けての呼び出しを戻り先で見分ける、`main` の前後は比べない、`new[]`・`delete[]` の要素ごとの呼び出しは 1 回に数える（`frame.site`）、コンパイラが作る関数の中からの呼び出しは比べない（`site: 'implicit'`）
- 5c も済み（ADR-009 の追記 5c）：`vector`（配列タブに出る）・`map`（ヒープの側の箱）・例外（`CppThrow`。抜けるときのデストラクタ、`CatchBinding`、捕まえられなければ terminate）・`sort`/`reverse`/`max`/`min`/`swap`。`tests/cpp-cases/14〜17` が g++ の出力と g++ + gdb の変数の状態に一致
- あわせて：配列・構造体・vector・map を指す参照は箱への矢印（`map` の要素はマスへ）。フレームの型の表を書くたびに新しく（同じ名前・違う型の変数の型が、後の型に変わって見えていた。C にも効く）
- 次にやること：**5d**（C++ のサンプルを JS 版の 21 本に対応させる（C 版のサンプルを C++ の書き方に）＋ C++ 向け（参照・クラス・vector・map・例外）、マニュアル（`manual/cpp/`）、サイトの直下を C++ 版に（`scripts/build.mjs` の SITES の out を `web/`）、公開の確認）

## 0''. Phase 4 のあと（2026-11-30）

- **配列タブで、ポインタの指す配列を見せる**（ADR-008、画面は JSVisualizer の ADR-057、タグ `multilang-2026.11.30.2`）：`int *a = malloc(…)`・引数 `int arr[]` を配列として、`p = a + 2` をマス目の下の印として描く。文字のマスを `'c'` と書く
- **他のリポジトリに回す課題の台帳**（HAR-016）：`../agentic-coding-notes/cross-repo/`。セッションの始まりに hook が、このリポジトリに関係する「まだ」の項目を見せる。報告書・ADR で他のリポジトリに回す課題を書くときは、台帳に載せて番号（`XR-NNN`）で指す（テストが強制）。2026-11-30 時点の「まだ」：XR-001（学期後のマージ）・XR-003（静的な領域の欄）・XR-006（HEAP の箱の番号）・XR-007（構造体の配列のマスの幅）
- hook の修正：heredoc で書いたコミットのメッセージの「test:dom」を読むようにした（HAR-016）

## 0'''. Phase 4 を終えたとき（2026-11-30）

**Phase 4（C のアプリ）は済み**（[phase4-report.md](phase4-report.md)）。次は **Phase 5（C++）**。2026-11-30 にリポジトリを公開し、https://tntetsu.github.io/CppVisualizer/c/ に公開した（公開は `gh workflow run ci.yml` の手動の実行。push では公開しない）。

- マニュアル：`manual/c/manual.html`・`manual.en.html`、画像 21 枚 × 2 言語（`manual/c/ja`・`en`）。撮り直しは `node scripts/capture-manual-screenshots.mjs`（ポート 8163）。ビルドが `web/c/` にコピーし、画面の「?」が開く
- 形のテスト `tests/manual.test.js`（画像・リンク切れ、日英の節と画像の並び、サンプルの数）
- README（日本語・英語）
- 公開の仕組み：`ci.yml` に、手動で実行したとき（workflow_dispatch）だけ `web/` を GitHub Pages に公開するジョブを足した。サイトの直下は、C++ 版ができるまで `c/` へ移る案内のページ（`scripts/build.mjs`）
- 全 25 本 × 全タブでブラウザのエラー 0 件。テスト：`npm test` 509 件
- 画面・共通コアは変えていない（タグは `multilang-2026.11.30` のまま）

### 次のセッションの最初にやること

1. （済み：公開）PyVisualizer の `docs/multilang-plan.md` 4.3 節からこのリポジトリの計画書へのリンクを足す（PyVisualizer の main を変えるので、確認してから）
2. Phase 5（C++）の前に：関数へのポインタ（`qsort`）を入れるかの検討（開発計画書 5 節）
3. Phase 5：開発計画書 1 節の C++ の範囲。サイトは `web/`（直下）。`scripts/build.mjs` の `SITES` に C++ を足すと、直下の案内のページは作られなくなる（`web/app.bundle.js` があるとき）。マニュアルは `manual/cpp/` に
4. 残った課題（phase4-report 6 節）：HEAP の箱の番号が確保した順でない（画面の変更）、`(→[0])[i]` の読みやすさ

---

## 0'''''. Phase 3 を終えたとき（2026-11-30）

**Phase 3（C の言語プロファイル）は済み**（[phase3-report.md](phase3-report.md)、ADR-006）。次のセッションは **Phase 4（C のアプリ）** から。

- 式評価のビュー：配列を渡す所は `&arr[0]`、後置の演算子の左のポインタは `(&arr[0])[2]`。`&m[1][3]`。`static int`。解放し忘れはコンソールの最後の注意の行（画面の言語で）
- 画面（JSVisualizer の作業ブランチ）：解放し忘れた箱を描くため、値の見せ方に `unreachable`・`leaked` を足した（ADR-056 の追記）。タグ `multilang-2026.11.30`（CI の参照も上げた）
- 撮影の道具に `--lang en`
- 2026-11-30 に main を push した（Phase 2・3 のコミット）
- そのあと、利用者の依頼で：注意（`if (x = 1)` など 12 種。ADR-007）、終わった時点の解放し忘れた箱をメモリのビューに描く（ADR-006 の追記）、兄弟の画面の比較を 1 時間から 6 分に（HAR-015）。自分自身を指す構造体の型が JSON にできず、連結リストのポインタがいつも「変わった」になっていた不具合も直した
- JSVisualizer の作業ブランチとタグ `multilang-2026.11.30`、このリポジトリの main を push 済み（CI は成功）
- 画面を変えたら `node scripts/check-siblings.mjs`（JS 版と関係する言語だけ。タグの前は `--all`、約 6 分）
- テスト：`npm test` 501 件。わざと壊す確認 37 通り

### 次のセッションの最初にやること（Phase 4）

1. JavaVisualizer の Phase 4（マニュアル・デプロイ）の報告書と、`.github/workflows/deploy.yml` を読む（handoff 3 節の表）
2. マニュアル（日本語・英語）。サンプルの一覧は `samples/c/samples.json`
3. デプロイの仕組み（`…/CppVisualizer/c/`。push ではテストとビルドだけ、公開は手動）。**公開・リポジトリの公開設定の変更は、利用者に確認してから**
4. Phase 3 の残り：4 節の 3 つのうち、注意と解放し忘れた箱は済み（報告書の追記）。式評価のビューで malloc の領域を指すポインタが `(→[0])[i]` と書かれる読みやすさは、授業で使ってみてから

---

## 0''''. Phase 2 を終えたとき（2026-11-27）

**Phase 2（C のエンジンの MVP）は済み**（[phase2-report.md](phase2-report.md)）。次のセッションは **Phase 3（C の言語プロファイル）** から。

- このセッションの最後に足したもの：`fgets`・`sprintf`・`snprintf`・`atof`・`strchr`・`strrchr`・`strstr`・`isalnum`、`scanf` の幅・`%*d`・`%x`・`%o`（`tests/cases/22_input_library.c`）。まだ対応していないライブラリの関数は「まだ対応していません」（ADR-004 の追記）。配列へのポインタの宣言（`int (*p)[3]`）も「まだ対応していません」
- 関数へのポインタ（`qsort`）は MVP の外のまま（Phase 5 の前に検討）
- テスト：`npm test` 411 件。わざと壊す確認 32 通り

### 次のセッションの最初にやること（Phase 3）

1. [phase2-report.md](phase2-report.md) の 4 節（残った課題）と、[phase1-report.md](phase1-report.md) の 4 節を読む
2. 値の見せ方の課題を決める（ADR）：`static` の変数の印、式評価のビューのポインタの書き方（`&arr[0][1]` の読み違え）、配列の 1 つ先を指すポインタ、止めない警告を「注意」として見せるか。画面（JSVisualizer の作業ブランチ）を変えるなら、JS・Python・Java が変わらないことを `node scripts/check-siblings.mjs` で確かめてからタグ
3. 英語表示（実行時エラーの見出し）と、解放し忘れ（`leaks`）の知らせ方
4. Phase 3 の報告書

---

## 0'''. Phase 2 の途中（2026-11-27）

**Phase 2 を進めている**。このセッションでは、静的な検査の範囲を決め（ADR-004 の末尾の追記「静的な検査の範囲」）、構文エラーを gcc と同じ順・文面で知らせるようにし（ADR-001 の末尾の追記）、`printf` の書式の大量比較と `memset`・`memcpy` を足し（ADR-002 の追記）、サンプルを 25 本にした。

- 止めるもの：gcc 14 でエラーになったもの（暗黙の宣言・型のない宣言・型の違うポインタ・ポインタと整数・`return` の値の有無）と、`-Wall` の警告のうち結果が決まらないもの（`printf`・`scanf` の書式と引数の型の違い・引数の不足、文字列リテラルとの `==`、`void main`）。英語は gcc の警告と同じ文面で、`tests/stricter/`（35 種）が gcc の警告（`-Wall -pedantic`）と行・文面を比べる
- 止めないもの：`if (x = 1)`・使わない変数など、意味の決まっている警告（Phase 3 で「注意」として見せるかを決める）
- まだ対応していない構文は `tests/unsupported/`（可変長の配列・関数の中の `#define`・`#ifdef`・`switch` の前の文）
- 書式の照らし合わせは `src/engine/format-spec.js`。書式が文字列リテラルなら静的な検査、そうでなければ実行時に同じ関数で調べる。これで `printf("%d", 1.5)` が JS のエラー（BigInt）で落ちていた不具合も直った
- ハーネス：わざと壊す確認が `git mv` した移動を写していなかった（HAR-012）。壊し方は 25 通り
- **構文エラー**（ADR-001 の末尾の追記）：lezer が誤りを見つけたら、まず関数の本体の文の形を gcc と同じ順で読む（`src/engine/structure.js`）。`for (…; i++ {`・`if x > 0)`・`case 1` の `:` の忘れ・余分な `}`・`else` の位置・`08` など、よくある誤り 24 例のうち 22 例が gcc と同じ行・文面になった（`tests/compile-errors/` に 37 種を足した）。あわせて、後ろの誤りのせいで関数の先頭の正しい宣言（`int i = 0, x = 1;`）を誤りとしていた不具合を直した。gcc が意味の誤りとして先に知らせる 2 例（`then`・`int b[3] = 1, 2, 3};`）は違うまま
- 正しいプログラムを誤りとしないことは `tests/structure.test.js`（全サンプル・全比較ケース）。わざと壊す確認（28 通り）で、以前の不具合を戻してもテストが見逃すことが分かり、読み方がやめたあとの形のテストを足した
- ハーネス：画面の回帰テストが、あとから描かれる実行トレースの図のせいで偽の違いを出した（HAR-013）。取り込みを `scripts/lib/page-snapshot.mjs` にまとめて直した
- テスト：`npm test` 402 件

- **`printf` の書式の大量比較**（`tests/format.test.js`）：乱数で作った約 3,000 個の書式の指定（フラグ・幅・精度・長さ・`*`、丸めのちょうど真ん中の値を含む）を glibc と比べ、すべて一致。見つけた不具合：`%#g` で数字が 1 桁のとき小数点を落としていた（`1.e-83`）。NaN は `-nan` にした（ADR-002 の追記）
- **`memset`・`memcpy`・`memmove`**（ADR-002 の追記）：範囲のスカラーを並べて扱う。`tests/cases/20_memset_memcpy.c` が gcc の出力・gdb の変数の状態と一致。重なる `memcpy`・範囲の外は未定義動作として止める。スカラーの途中で切れる範囲・型の違う写し方は「まだ対応していません」
- わざと壊す確認は 31 通り（丸めの誤りを最初は見逃したので、ちょうど真ん中の値を生成に足した）

- **サンプルを 25 本に**（JS・Java 版の 01〜14・18〜23 に対応。C の分類に `scanf` の入力の 34 を足した）。目録は Java 版と同じ分類。すべて gcc の出力・gdb の変数の状態と一致、全サンプル × 全タブでブラウザのエラー 0 件
- **不具合**：関数の中の `static` の変数を呼び出しのたびに作り直していた（`1 1 1`）。ブロックごとの残るスコープにし、gdb との比較にも入れた（ADR-002 の追記、`tests/cases/21_static_local.c`）
- ハーネス：撮影の道具が `--help` をサンプルの名前と読み、リポジトリの直下に画像を書いた（HAR-014）。わざと壊す確認は 32 通り

### 次のセッションの最初にやること（Phase 2 の続き）

1. Phase 2 の残り：関数へのポインタ（`qsort`）を入れるかの検討（入れるなら structure.js の宣言の読み方も足す）。そのあと、5 節の MVP の範囲（`development-plan.md`）と照らし合わせ、足りないもの（`do`/`while` などはある。`atof`・`strchr`・`sprintf` など入門でよく使うライブラリ）を洗い出す
2. Phase 2 の報告書（`docs/phase2-report.md`）を書き、開発計画のステータスを「済み」にする
3. Phase 3 に回したもの：`static` の変数の見た目、式評価のビューのポインタの書き方（phase1-report 4 節）、`if (x = 1)` などの「注意」の見せ方

---

## 0''. Phase 1 を終えたとき（2026-11-27）

**Phase 1（土台の調整）は済み**（[phase1-report.md](phase1-report.md)、ADR-005、JSVisualizer の ADR-056）。次のセッションは **Phase 2（C のエンジンの MVP）** から。

- 画面（`../JSVisualizer-multilang`、`feature/multilang`）：言語プロファイルの `valueModel` に省略できる `pointer`・`inFrame`・`embedded`・`stale` を足し、メモリ・オブジェクトのビューで使う。JS・Python・Java は持たないので画面は変わらない（比べた結果は報告書 3 節）
- CppVisualizer：`memory.js` の `pointee()`、`lang/c.js` の新しい見せ方（ポインタは `&a[2]` と書き、矢印は `pointer` で）
- テスト：`npm test` 237 件。`npm run coverage:check` は理由のない行 0

### ハーネス（2026-11-27 に入れた。まず [docs/harness/README.md](harness/README.md) を読む）

- **hooks が効いている**：運用中の `../JSVisualizer`・`../JSInterpreter`・`../BhvVisualizer` は書き換えられない。push は利用者に確かめる。`pkill -f` は使えない
- **コミットの前に印が要る**：`src/`・`tests/` を変えたら `npm run coverage:check`、エンジン・言語プロファイル・サンプルを変えたら `npm run test:dom`、テスト・hook を変えたら `npm run mutation:check`。書き換えとコミットは別のコマンドにする
- 画面（作業ブランチ）にタグを付ける前に `node scripts/check-siblings.mjs`（約 1 時間）
- 失敗したら、指示を足すだけで済ませず、ハーネスを直して `docs/harness/HAR-NNN-*.md` に記録する
- 環境は `npm run doctor` で点検する

### 次のセッションの最初にやること（Phase 2）

1. [phase1-report.md](phase1-report.md) の 4 節（残った課題）と、[phase0-report.md](phase0-report.md) の 8 節（Phase 2 の作業項目）を読む
2. 静的な検査の範囲を決める（gcc の警告のどれを止めるか。`tests/stricter/` の 10 種＋`i = i++` の形。ADR-004 に追記）
3. 構文エラーの説明を、よくある誤りで gcc の文面に合わせて広げる（`for (…; i++ {`・`if x > 0)` など）
4. `printf` の書式の大量比較（JavaVisualizer の `tests/format.test.js` に当たるもの）、`memset`・`memcpy`
5. サンプルと比較のケースを増やす（JS 版の 21 本に対応させる。サンプルは 1 行 1 文で書く。gdb との比較のため）

---

## 0'. Phase 0 を終えたとき（2026-11-26 夜）

**Phase 0（スパイク）は済み。Go**（[phase0-report.md](phase0-report.md)、ADR-001〜004）。次のセッションは **Phase 1** から。

- Phase 0 のコードはコミット済み（abf15b3。push はしていない）。`npm run test:dom` が使える（HEAD と比べる）
- PyVisualizer の `docs/multilang-plan.md` 4.3 節から、このリポジトリの計画書へのリンクを足した（PyVisualizer の main、c4d875c。push はしていない）
- テスト：`npm test` 197 件（gcc・gdb の結果は `tests/.cache/` に残すので 2 回目から数秒）。`npm run coverage:check` は行 99.1%、通っていない 26 行はすべて理由を登録済み
- 画面・共通コアは **変えていない**（タグ `multilang-core-2026.11.25.2`・`multilang-2026.11.26.2` のまま）

### 次のセッションの最初にやること（Phase 1）

1. [phase0-report.md](phase0-report.md) の 3.3 節（画面の問題）と 8 節を読む。スクリーンショットは [docs/phase0/](phase0/)
2. JSVisualizer の作業ブランチ（`../JSVisualizer-multilang`）で、メモリのビュー（`src/views/memory-view/index.js`）を C に合わせて広げる設計を決める（ADR）：
   - ポインタを、指す先（変数・配列の要素・構造体のフィールド）への矢印 1 本で描く（いまは「`int *` の箱」を経由した 2 段の矢印。言語プロファイルの `valueModel` が `kind: 'object'` で箱にしている）
   - スタックの配列・構造体をフレームの中に描く（いまは Heap の側）。ヒープ（malloc）と静的な領域（文字列リテラル・グローバル）を分ける
   - 変数を指すポインタ（`&x`。いまは文字）を矢印にする
   - 解放した領域・終わったスコープの領域の見せ方
   - 値の書き方 `(→: {…})`（式評価・変数のビュー）
   - JS 版・Python 版・Java 版の見え方は変えない（言語プロファイルで切り替える形にする）
3. 足したら、JS 版の画面（PyVisualizer の `scripts/capture-js-dom.mjs`）・Python 版のテスト・Java 版の `npm test` と `npm run test:dom` が変わらないことを確かめ、新しいタグを付けて参照を上げる（CLAUDE.md「作業上の注意」）
4. Phase 1 の報告書 `docs/phase1-report.md`

### Phase 0 で分かったこと（CLAUDE.md の「C で分かったこと」にも書いた）

- `@lezer/cpp` の式の木は C の優先順位と合わない → 式は `ExprParser` で読み直す（ADR-001）
- gcc は関数の引数を右から評価する。エンジンは左から（ADR-003）。比較のテストに順序に頼るプログラムを入れない
- gdb での変数の状態の比較のこつは `tests/tools/trace_states.py` の先頭
- gcc が警告だけで通すがエンジンが止めるもの（`tests/stricter/`）の範囲は Phase 2 で決める（ADR-004）

---

## 以下、リポジトリを作ったときの引継ぎ（2026-11-26。JavaVisualizer のセッションから）

このリポジトリは、JavaVisualizer の作業（Phase 0〜5 と公開、テストのルーチン作り）を終えたセッションで作った。次のセッションは、この文書を読んで Phase 0 から始める。

## 1. いまの状態

- `../CppVisualizer` を作り、`git init`・`npm install` まで済んでいる（`@lezer/cpp` 1.1.6・`@codemirror/lang-cpp` 6.0.3・共通コアと画面は兄弟ディレクトリの worktree を `file:` で参照）
- 文書：[CLAUDE.md](../CLAUDE.md)（方針・注意・ルーチン）、[development-plan.md](development-plan.md)（フェーズ計画・Phase 0 で決めること）、この文書
- **コードはまだない**。`docs/adr/` も空
- GitHub のリポジトリ `tntetsu/CppVisualizer` は **private** で作った（公開するかは、JavaVisualizer と同じく Phase 4 のあとに決める）

Phase 0 の前に分かっていること：

- `@lezer/cpp` は、C の基本（配列・ポインタ・構造体・`malloc`・`printf`）と C++ の基本（クラス・参照・`new`/`delete`・`vector`・`cout`）を構文エラーなしで読める
- C で `new`・`class` を変数名にしたプログラム（`int new = 1;`）は読めない（構文エラーのノードになる）。扱いは Phase 0 で決める（development-plan 8 節の 5）

## 2. 次のセッションの最初にやること

1. **`gcc`・`g++`・`gdb` を入れる（人の作業）**：この環境（Ubuntu 24.04、WSL）には入っていない。入れるには `sudo` のパスワードが要るので、利用者に次を実行してもらう：
   ```bash
   sudo apt update && sudo apt install -y build-essential gdb
   ```
   入ったことを `gcc --version`・`g++ --version`・`gdb --version` で確かめる。CI（`ubuntu-latest`）には `gcc`・`g++` は最初から入っている（`gdb` は入れる手順が要る）
   - **済み（2026-11-26）**：gcc・g++ 13.3.0、gdb 15.1。C（`-std=c17 -Wall -g`）と C++ のコンパイル・実行、`sizeof(long)` が 8（LP64）、gdb のバッチモードと **Python の API が使える**ことを確かめた（変数の状態の比較の道具は、gdb の Python スクリプトで作れる見込み）
2. CLAUDE.md・development-plan.md を読む。JavaVisualizer の `docs/phase0-report.md`（Phase 0 の報告書の形）と `CLAUDE.md` の「Java で分かったこと」も読む
3. **Phase 0（スパイク）**を、次の順で進める（JavaVisualizer の Phase 0 と同じ流れ）：
   1. `@lezer/cpp` の木を見て、C の入門の構文がどう読めるかを確かめる（JavaVisualizer の Phase 0 の `@lezer/java` の評価と同じ）
   2. メモリのモデルを決める（development-plan 3.1 節）。小さく試してから ADR-002 にする
   3. `parse.js`（AST の変換）・`interpreter.js`（評価器）・`memory.js` を、変数・`if`・`for`・関数・配列・ポインタ・`printf` が動くところまで作る
   4. 共通コア（`Recorder`・`TraceDebugger`）と画面（言語プロファイル）に載せて、全 12 タブを見る。足りないもの（ポインタの矢印など）を洗い出す
   5. `gcc` との比較テスト（出力）と、`gdb` での変数の状態の取り出しを試す
   6. 報告書（`docs/phase0-report.md`）に、Go / No-Go と、Phase 1 で画面に足すものを書く

## 3. JavaVisualizer から写すもの

ファイルを写して、C/C++ 用に直すのが早い。直すときの注意も書く。

| 役割 | JavaVisualizer のファイル | 写すときの注意 |
|---|---|---|
| ビルド | `scripts/build.mjs` | サイトを 2 つ（`web/` に C++、`web/c/` に C）にする。サンプルも 2 組 |
| エンジンだけで実行 | `scripts/run.mjs` | |
| 全サンプル × 全タブのスクリーンショットとブラウザのエラー | `scripts/capture-spike.mjs` | ポートを変える（Java は 8126・8127 を使っている） |
| 画面の回帰テスト | `scripts/capture-dom.mjs`（`npm run test:dom`） | そのまま使える（HEAD を git worktree にビルドして並べる）。座標・px を取り除く正規化もそのまま |
| カバレッジの抜けの確認 | `scripts/coverage-check.mjs`（`npm run coverage:check`）、`tests/coverage-allowlist.json` | そのまま使える。allowlist は空（`{}`）から始める |
| 本物との比較（出力・例外・コンパイルエラー） | `tests/oracle.test.js`、`tests/tools/java-oracle.js` | `java Main.java` を `gcc` でのコンパイルと実行に置き換える。`tests/cases/*.c`・`tests/compile-errors/*.c` に足すと自動で比較に入る形にする |
| 変数の状態の比較 | `tests/line-state.test.js`、`tests/tools/TraceStates.java`（JDI）、`tests/tools/state-changes.js` | JDI の代わりに `gdb`。チェックポイントは「同じフレームで行が変わった最初の enter のイベント」と、メソッドに入った・抜ける所、呼んだ先から戻った所（行の途中）。値の書き方は両側でそろえる |
| 書式の大量比較 | `tests/format.test.js`、`tests/tools/FormatEcho.java` | `printf` の C の書式（`%g`・`%e` など）に直す |
| 英語の文面の漏れ | `tests/messages-en.test.js`、`src/engine/messages-en.js` | エラーを作る場所で日本語と英語（`gcc` の文面）を対にする |
| ADR の例のテスト | `tests/adr-examples.test.js` | |
| 本物と比べられない所の形のテスト | `tests/value-model.test.js` | 画面への値の見せ方（`valueModel`）、`%p` のアドレスの形など |
| デバッガー（ノードの分類） | `src/engine/java-debugger.js` | 「人」のステップで止まる所（`stopOnExit`・`call` など）。下の 4 節の注意 |
| 言語プロファイル | `src/lang/java.js`、`src/register-java.js`、`src/app.js` | C と C++ の 2 つ |
| CI とデプロイ | `.github/workflows/deploy.yml` | push ではテスト（`npm run coverage:check`）とビルドだけ、公開は手動（workflow_dispatch）。ビルドとデプロイは別のジョブにする。`gcc`・`gdb` を入れる手順を足す |

## 4. JavaVisualizer で分かったこと（同じ失敗を避ける）

画面・共通コアとの組み合わせ：

- コード表示のオレンジ（評価中の式）は、トレースのイベントの `end` で決まる。**`end` は式にだけ付け、文には付けない**
- 「人」のステップで止まってほしい所（ループ変数への代入・例外を捕まえた所など）は、専用のノード（`LoopBinding`・`CatchBinding` など）として記録し、ノードの分類（`stopOnExit`）と言語プロファイルの `traceRowTypes` に入れる
- 共通コアの「人」のステップは、**呼び出しの直後のノードを本体の始まり**とみなす。本体の最初のノードがそれ自身呼び出しだと止まらない（Java では、ラムダ式の本体を `LambdaBody` で包み、組み込みのメソッドから呼ぶ 1 回を `LambdaCall` にして直した。ADR-010）。C の関数ポインタ・`qsort` の比べる関数で同じことが起きる
- 画面が ESTree の名前で特別な扱いをしていることがある（制御フローのビューは `ArrowFunctionExpression` を、変数に入れたときだけ別の関数として描く）。合わないときは別の名前にする
- トレースのイベントの値は、その時点で複製して記録する（共通コアの ADR-017）。値の表現に新しい種類（ポインタ・構造体など）を足したら、スナップショットの複製（`createCloner` に渡す hook）にも足す。不変の値は複製しない
- 画面への値の見せ方（`valueModel`）は、ビューが `kind`（`sequence` は JS の配列であること）・`entries`・`label`・`brackets` などを尋ねる。値の種類を足したら全部に足し、`tests/value-model.test.js` で決めた形をテストにする

本物との比較：

- 期待値は人が書かず、本物の処理系に出させる。入力のプログラムは、機能の境目を狙って書く（Java の `HashMap` では、表が広がる所・1 か所に 9 個集まる所）
- 変数の状態の比較では、本物の側のぶれ（JDK の中から呼ばれるラムダ式のフレームが 2 回記録される、など）は、両側で比べない所を決めて記録する。比べる道具（JDI 側）にも誤りがありうる（JDK のクラスのフレームを記録していた、`keySet()` の中身を書けていなかった）
- 本物の値と違うことにしたもの（ハッシュ値・`Math.random()`）は、形（書き方）と「何度実行しても同じ」をテストにする。C では `%p` のアドレス・`rand()`・未初期化の値が当たる
- **カバレッジの抜けにテストを足すと、本物との食い違いがよく見つかる**（Java では 9 件。例外の文面・`printf` の途中までの出力・`Math.round(int)` の型など）。早いうちから `coverage:check` を回す

静的な検査：

- エラーを作る場所で、日本語の説明と本物の英語の文面を対にする（`compileError(日本語, loc, 英語)`）
- 型が分からない式は `null` とし、検査を見送る（誤ってエラーにしない）
- メソッドの呼び出しは、受け手の型を引数より先に求める（引数の中のラムダ式の型に使った。ADR-011）

進め方：

- フェーズごとに ADR と報告書を書き、CLAUDE.md と development-plan のステータスを更新する
- コミット・プッシュ・公開は、利用者に確認してから（「お願いします」と言われたら、その回の分を進める）
- 時間のかかるもの（`test:dom` は約 5 分）は、ローカルで動くスクリプトなので、クレジットの心配は小さい。結果は最後の数行だけを読む

## 5. 兄弟リポジトリ（2026-11-26 時点）

- 共通コア：`../JSInterpreter-core`（JSInterpreter の `feature/interp-core`）。タグ `multilang-core-2026.11.25.2`・`multilang-master-2026.11.25.2`
- 画面：`../JSVisualizer-multilang`（JSVisualizer の `feature/multilang`。最新 88da21c）。タグ `multilang-2026.11.26.2`
- C のために画面・共通コアを変えたら、新しいタグを付け、JS 版の画面（PyVisualizer の `scripts/capture-js-dom.mjs`）・Python 版・Java 版（JavaVisualizer の `npm test`・`npm run test:dom`）が変わらないことを確かめる
- PyVisualizer の `docs/multilang-plan.md` 4.3 節から、このリポジトリの計画書へのリンクを足す（「各リポジトリの計画書を作ったら、この文書からはその計画書へリンクする」の決まり。PyVisualizer の main を変えるので、利用者に確認してから）
