# CLAUDE.md

このファイルは、Claude Code がこのリポジトリで作業する際のガイドです。

## プロジェクト概要

**CppVisualizer** は、C と C++ のプログラムの実行過程をステップごとに可視化する、プログラミング教育用の Web アプリです。[JSVisualizer](../JSVisualizer)（JavaScript 版。授業で本番稼働中）、[PyVisualizer](../PyVisualizer)（Python 版）、[JavaVisualizer](../JavaVisualizer)（Java 版。2026-11-26 に Phase 5 まで公開）に続く言語で、同じ画面・同じ 12 種類のビューを使います。

1 つのリポジトリで C と C++ の両方を扱います。評価器は 1 つ書き、言語プロファイルを C と C++ の 2 つにします。**C を先に作り、C++ はその上に足します**。公開は 2 つのサイトに分けます（C 版は `…/CppVisualizer/c/`。ツールの名前は CVisualizer。C++ 版は `…/CppVisualizer/`）。

多言語化の全体の計画は [PyVisualizer の docs/multilang-plan.md](../PyVisualizer/docs/multilang-plan.md)（4.3 節が C と C++）。このリポジトリの計画は [docs/development-plan.md](docs/development-plan.md)。**作業を始めるときは、まず [docs/handoff.md](docs/handoff.md)（引継ぎ）を読む**。

方針の要点（JavaVisualizer と同じ）：

- **評価器は C/C++ 用に新しく書く**。JS・Python・Java の評価器には変換しない（ポインタ・アドレス・整数の型の大きさ・未定義動作など、意味が違う）
- **共通化はトレース（実行状態の配列）より上の層で行う**。JSInterpreter の共通コア（`Recorder`・`TraceDebugger`・ステップ操作・TraceEvent の形）と、JSVisualizer の画面（12 種類のビュー・言語プロファイル）を使う
- **実行時の状態はすべて配列に記録する**（オムニシェント・デバッグ。プログラムを最後まで実行してから、ステップ実行で見せる）
- **AST のノード型名は、意味が同じ構文には JS（ESTree）の名前を使い**、C/C++ 固有の構文には新しい型を足す。ただし、画面が ESTree の名前で特別な扱いをしていて、C/C++ には合わない場合は、別の名前にする（JavaVisualizer のラムダ式は、制御フローのビューの扱いのため `LambdaExpression` にした。ADR-010）
- 言語ごとの差（ノードの分類・値の見せ方・エディタ・サンプル・エラーメッセージの英語化）は**言語プロファイル**でフロントエンドに渡す
- パーサーは `@lezer/cpp`（C も C++ の文法で読む）＋ 自前の AST 変換（構文エラーの説明は自前）
- **未定義動作は、まねずに検出して説明する**（範囲外の添字・解放後の使用・二重解放・未初期化の値の読み出し・ヌルポインタの参照）。本物の処理系では結果が決まらないので、比較テストの対象から外し、検出をテストする

**現在のステータス**: **Phase 0（スパイク）済み（2026-11-26。Go）、Phase 1（土台の調整）済み（2026-11-27）**。Phase 0：C のエンジンを、共通コア・画面を変えずに載せた。本物の gcc との比較（出力・エラーの文面・gdb での変数の状態の変化・演算子の優先順位の大量の式）がすべて一致（[phase0-report.md](docs/phase0-report.md)、ADR-001〜004）。Phase 1：画面（JSVisualizer の作業ブランチ）の言語プロファイルに省略できる関数（`pointer`・`inFrame`・`embedded`・`stale`）を足し、ポインタを指す先への矢印 1 本で、関数の配列・構造体をフレームの中に描くようにした。JS 版・Python 版・Java 版の画面は変わらない（[phase1-report.md](docs/phase1-report.md)、ADR-005、JSVisualizer の ADR-056）。あわせて**ハーネスエンジニアリング**（agentic-coding-notes の 07 章の H1〜H4）の段階 A〜C を済ませた（[docs/harness-plan.md](docs/harness-plan.md)・[docs/harness/](docs/harness/README.md)。hooks・CI・印・わざと壊す確認・画面の DOM のテスト）。**Phase 2（C のエンジンの MVP）済み（2026-11-27）**：MVP の範囲の C が、本物の gcc・gdb との比較（出力・変数の状態・エラーの文面・書式）ですべて一致（[phase2-report.md](docs/phase2-report.md)。静的な検査の範囲：ADR-004 の追記、構文エラー：ADR-001 の追記、`memset`・`static`：ADR-002 の追記）。**Phase 3（C の言語プロファイル）済み（2026-11-30）**：式の中のポインタのかっこ・配列の受け渡し・1 つ先のポインタ・`static` の印・解放し忘れの知らせ（[phase3-report.md](docs/phase3-report.md)、ADR-006。画面・共通コアは変えていない）。**Phase 4（C のアプリ）済み（2026-11-30）**：マニュアル（日本語・英語、`manual/c/`）・README・公開の仕組み（CI を手動で実行したときだけ GitHub Pages へ）。2026-11-30 にリポジトリを公開し、https://tntetsu.github.io/CppVisualizer/c/ に公開した。全サンプル × 全タブでブラウザのエラー 0 件（[phase4-report.md](docs/phase4-report.md)）。**Phase 5（C++）済み（2026-11-30）**：5a（`cout`/`cin`・参照・多重定義・`new`/`delete`・`std::string`・範囲 `for`・`auto`）、5b（クラス・コンストラクタ・デストラクタの時期）、5c（`vector`・`map`・例外）、5d（サンプル 30 本・マニュアル `manual/cpp/`・C++ 版をサイトの直下に）。本物の g++・gdb との比較がすべて一致（[phase5-report.md](docs/phase5-report.md)、ADR-009 とその追記）。2026-11-30 に C++ 版を https://tntetsu.github.io/CppVisualizer/ に公開した（C 版は …/c/）。**Phase 6（関数を値として渡す）済み（2026-11-30）**：6a（C の関数へのポインタ・`qsort`・`bsearch`。比べ方の関数を glibc と同じ順に呼ぶ）、6b（C++ の `sort` の比べ方の関数・ラムダ式。libstdc++ の `std::sort` を写す）。本物の gcc・g++・gdb との比較がすべて一致（[phase6-report.md](docs/phase6-report.md)、ADR-010 とその追記）。**Phase 8（参照を返す関数）済み（2026-11-30）**：`Vec &operator+=`・`operator[]`・`operator=`・`++` も（[phase8-report.md](docs/phase8-report.md)、ADR-013）。**Phase 7（継承・仮想関数・演算子の多重定義）済み（2026-11-30）**：本物の g++・gdb との比較がすべて一致（[phase7-report.md](docs/phase7-report.md)、ADR-011・ADR-012）。次にやることは [docs/handoff.md](docs/handoff.md) の「次のセッションの最初にやること」。

## 関連リポジトリ

| リポジトリ | 役割 | CppVisualizer との関係 |
|---|---|---|
| [../JavaVisualizer](../JavaVisualizer) | Java 版（いちばん新しい先行例） | **第一の手本**。構成・テスト・スクリプト・CI・文書の作りは、JavaVisualizer のものを写して C/C++ 用に直す（下の「JavaVisualizer の手本」） |
| [../PyVisualizer](../PyVisualizer) | Python 版（最初の先行例） | 多言語化の全体の計画（`docs/multilang-plan.md`）がある。画面を変えたとき、Python 版の画面と比べる（`scripts/check-siblings.mjs`） |
| [../JSInterpreter](../JSInterpreter) | JS のインタプリタ | 共通コア `js-interpreter/core` を使う（作業ブランチ `feature/interp-core`、worktree `../JSInterpreter-core`） |
| [../JSVisualizer](../JSVisualizer) | JS 版のサイト（画面とビュー） | 画面を言語プロファイルで共有する（作業ブランチ `feature/multilang`、worktree `../JSVisualizer-multilang`） |
| [../BhvVisualizer](../BhvVisualizer) | 学習ログの収集・分析（Firebase） | 授業で本番稼働中。学期中は触らない |

## リポジトリ全体の地図

Visualizer のファミリーと、その記事・論文・ノートのリポジトリの一覧・作った順番・依存と参照の関係は、[../agentic-coding-notes/docs/projects-map.md](../agentic-coding-notes/docs/projects-map.md)（非公開）にまとめている。ここには写さず、このリポジトリに要る依存先だけを書く。新しいリポジトリを作ったら、地図に 1 行足す。

## 作業上の注意

### 授業で本番稼働中のリポジトリ

JSVisualizer と BhvVisualizer は「ソフトウェア基礎論」（2026-09-30〜2027 年 1 月）で本番稼働中。BhvVisualizer は JSVisualizer の公開版を `<iframe>` で埋め込んでいるため、JSVisualizer の main への push はその日のうちに学生の画面を変える。

- JSInterpreter・JSVisualizer・BhvVisualizer の **main には触らない**（**hook が強制する**：`.claude/hooks/protect-production.py` が `../JSVisualizer`・`../JSInterpreter`・`../BhvVisualizer` の書き換えを止める。HAR-007）。マージは学期後（2027 年 2 月以降）で、その前に必ず確認を取る
- 画面（JSVisualizer）・共通コア（JSInterpreter）に C/C++ のために足すもの（ポインタの矢印・アドレス・未初期化の値・構造体の表示など）は、**作業ブランチ**（worktree の `../JSVisualizer-multilang`・`../JSInterpreter-core`）に足す。足したら、次の 3 つが変わらないことを確かめる（`node scripts/check-siblings.mjs` が変更前後のビルドの画面の HTML を比べる。ふだんは JS 版と、変更したファイルがその言語だけの機能を使う言語だけ。タグを付ける前は `--all` で 3 つすべてと比べ、hook が印を照らし合わせる。HAR-015）：JS 版の画面、Python 版の画面、Java 版の画面
- 作業ブランチに push しても、JSVisualizer のデプロイは動かない（デプロイは main への push だけ）
- **土台の参照はタグで固定する**（[multilang-plan.md](../PyVisualizer/docs/multilang-plan.md) 3.1 節）。2026-11-30 時点の最新は、JSInterpreter の `multilang-core-2026.11.25.2`・`multilang-master-2026.11.25.2`、JSVisualizer の `multilang-2026.11.30.2`（CppVisualizer の Phase 1 の C のメモリの見せ方、Phase 3 の解放し忘れた箱、ADR-008 の配列のビューのポインタ。ADR-056 とその追記、ADR-057）。CppVisualizer の CI はこのタグを参照する。作業ブランチに C/C++ のための変更を足したら、新しいタグを付けて、このリポジトリの CI の参照を上げる（同じ日に 2 つ目を付けるときは `.2`）。JavaVisualizer・PyVisualizer の参照は、それぞれの都合で上げる
- 手元の開発は、兄弟ディレクトリの worktree を `file:` で参照する（`package.json`）

### ハーネス（[docs/harness/](docs/harness/README.md)、計画は [docs/harness-plan.md](docs/harness-plan.md)）

- ルールは、できるだけ文章でなく仕組み（hooks・権限・テスト・CI）で強制する。どのルールをどの仕組みが強制しているかは [docs/harness/README.md](docs/harness/README.md) の表
- **他のリポジトリに回す課題**（直す先が別のリポジトリ、または他の言語の画面に及ぶので、その場で決めないもの）は、報告書に書くだけで終わらせず、台帳 [../agentic-coding-notes/cross-repo/](../agentic-coding-notes/cross-repo/README.md) に 1 件 1 ファイルで載せ、報告書・ADR からは番号（`XR-NNN`）で指す。セッションの始まりに hook が関係する「まだ」の項目を見せる。直したら台帳の項目を `done` にする（**テストが強制する**：`tests/docs.test.js`。HAR-016）
- **引継ぎは、頼まれなくても応答を終える前に今の状態にする**（利用者がいつセッションを終えても、次のセッションで続きができるように）。[docs/handoff.md](docs/handoff.md) の「0. 最新」の「今の状態」に、済んだこと・コミットしていない変更・push や公開の有無・確認待ちのこと・次にやることを書く（**hook が強制する**：Stop の hook `.claude/hooks/handoff-gate.py` が、引継ぎが最後の変更より古ければ応答を終わらせない。HAR-020）
- **失敗が起きたら、指示を足すだけで済ませない**。その回のうちにハーネス（テスト・スクリプト・hooks・CI）の側を直し、`docs/harness/HAR-NNN-*.md` に記録する（起きた失敗・変えた仕組み・確かめ方）
- hook に止められたら、返された理由に従う（回り道をして同じことをしない）。hook の判定が誤っているときは、hook を直し、`tests/harness.test.js` に例を足す
- CI（`.github/workflows/ci.yml`）は push・プルリクエストで `npm run coverage:check` を流す（手動で実行したときだけ、GitHub Pages に公開する。公開は利用者に確認してから）。兄弟リポジトリのタグを上げたら、CI の `env` も上げる（`tests/harness.test.js` が CLAUDE.md との食い違いを調べる）

### 確認を取ること

- push、GitHub のリポジトリの作成・公開設定の変更、タグの push、デプロイにつながる操作は、実行する前に確認を取る（「コミット・プッシュ・公開をお願いします」と言われたら、その回の分は進めてよい）。**仕組みが強制する**：`.claude/settings.json` の `permissions.ask` と hook `.claude/hooks/command-guard.py` が、push・公開につながる `gh` の操作で利用者に確かめる
- 計画・方針を変えたら [docs/development-plan.md](docs/development-plan.md) とこのファイルのステータスを更新する

### ドキュメント

- ドキュメントは日本語で書く（初学者にも分かる平易な日本語。英語のマニュアル・README は別に用意する）
- 設計上の決定は `docs/adr/ADR-NNN-*.md` に記録する（JSVisualizer・PyVisualizer・JavaVisualizer と同じ流儀）
- Phase ごとに報告書（`docs/phaseN-report.md`）を書く（JavaVisualizer の `docs/phase0-report.md`〜`phase5-report.md` と同じ形）

### テスト

- テストは Node 標準の `node:test` を使う（ES modules のまま追加の設定なしで動く）
- **C/C++ の意味の正しさは、本物の処理系と比べるテストで確認する**：同じプログラムを `gcc`・`g++` でもコンパイル・実行し、(1) 出力と終了のしかた、(2) 変数の状態の変化の列を比べる。(2) は `gdb` で取り出す（Phase 0 で作る。JavaVisualizer の `tests/tools/TraceStates.java`（JDI）に当たる）。**比べるのは未定義動作のないプログラムだけ**。未定義動作は、検出して説明することをテストする
- **演算子の優先順位と結合の向き**は、乱数で作った大量の式を本物と比べる（`tests/precedence.test.js`。JavaVisualizer と同じ）。C では、評価の順序が決まっていない所に副作用を置かない式だけを作り、未定義動作の式は、エンジンで止まるものを捨て、本物の側を UBSan 付きで動かして確かめる。テストを変えたら、エンジンをわざと壊して失敗することを確かめる
- **評価の順序**：順序が決まっていないだけのもの（`f() + g()`・引数の順）は、エンジンは左から評価し、本物と比べるテストに入れない（引数の中の 2 つ以上の関数の呼び出しは **テストが強制する**：`tests/eval-order.test.js`。HAR-018）。順序の決まっていない書き換え（`i = i++ + 1`）は未定義動作として静的な検査で止め、gcc の `-Wsequence-point` の警告と比べる（`tests/sequence.test.js`。ADR-004 の追記）
- **利用者に見える ADR には例とテストを付ける**：画面やステップ実行で何が表示される／されないかを決める・直す ADR には、利用者に見える例（入力のプログラムと「表示される／されない」）を実装用語なしで書き、同じ例をテストにする（テスト名に ADR 番号。`tests/adr-examples.test.js`）。テストは、直す前のコードで失敗することを確かめてから足す
- **エラーメッセージ**：日本語は初学者向けの説明、英語表示では本物の処理系（`gcc`・`g++`）と同じ文面。エラーを作る場所で日本語と英語を対にし、訳し漏れを、エンジンのソースからメッセージを集めて検出するテストを最初から作る（JavaVisualizer の `tests/messages-en.test.js`）
- **ルーチン**（JavaVisualizer で決めたもの。Phase 0 の途中から、スクリプトを写して始める）：
  - `src/` を変えたら、コミットの前に `npm run coverage:check` を流す（**hook が強制する**：通ると印が書かれ、`commit-gate.py` が照らし合わせる）。テストが通っていない行のうち、理由（`tests/coverage-allowlist.json`）のないものが出たら、(1) 届く行ならテストを足す（本物と比べられるものは比較のケースに、比べられないものは決めた形のテストに）、(2) 届かない守りの行なら理由を書いて登録する。CI もこれで流す
  - エンジン（トレースの形）か言語プロファイル（画面への見せ方）を変えたら、コミットの前に `npm run test:dom`（**hook が強制する**。表示が変わったら、コミットのメッセージに「test:dom」と意図した違いを書く）（HEAD と作業中のソースで、全サンプル × 全タブの表示を比べる）を流し、出た違いが意図どおりかを読む

## JavaVisualizer の手本

同じ役割のものは、JavaVisualizer の作りに合わせる（ファイルを写して C/C++ 用に直すのが早い）。対応表と、写すときの注意は [docs/handoff.md](docs/handoff.md) の 3 節。

## コマンド

```bash
npm install                     # 兄弟ディレクトリに ../JSInterpreter-core・../JSVisualizer-multilang が必要（file: 依存）
npm test                        # 全テスト（本物との比較に gcc・gdb が必要。結果は tests/.cache/ に残す）
npm run coverage:check          # カバレッジの抜けの確認（2 分ほど）
npm run test:dom                # 画面の回帰テスト（HEAD と作業中のソースを比べる。C 版・C++ 版。ポート 8129・8130）
node scripts/build.mjs --serve  # ビルドして確認 http://127.0.0.1:8125/（C++ 版）・/c/（C 版）（Python は 8123、Java は 8124）
node scripts/run.mjs main.c [入力]       # エンジンだけで実行（.cpp なら C++ として）
node scripts/capture-spike.mjs <出力先>  # 全サンプル × 全タブのスクリーンショットとブラウザのエラー（ポート 8128）
node scripts/shot.mjs <サンプル|ファイル.c> --human 6 --tab memory -o 出力.png   # 1 つの場面の撮影（ポート 8162）
node scripts/capture-manual-screenshots.mjs [c|cpp]   # マニュアル（manual/c/・manual/cpp/）の画像を撮り直す（画面を変えたら。ポート 8163）
npm run doctor                  # 開発環境の点検（gcc・gdb・兄弟の worktree・Chromium）
npm run mutation:check          # わざと壊す確認（mutation）：わざと壊して、テストが見つけるか（テスト・hook を変えたら。約 5 分。手で選んだ壊し方で、網羅的なミューテーションテストではない。docs/harness/README.md）
node scripts/check-siblings.mjs # 画面を変えたとき、JS 版（と関係する言語）の画面が変わらないか。--all で 3 つすべて（タグの前）
gcc -std=c17 -O0 -g main.c -lm && ./a.out   # 本物で実行（比較の正解。tests/tools/gcc-oracle.js と同じオプション）
```

## C で分かったこと（Phase 0）

- **`@lezer/cpp` の式の木は使わない**（`*p = 1` を `*(p = 1)` と読むなど）。木からは式の範囲だけを使い、`parse.js` の `ExprParser` で読み直す。`@lezer/cpp` が誤りとした文も、自前の解析器で読み直してから説明を選ぶ（ADR-001）
- gcc のエラーの文面の書き方：記号は `';' token`、名前は `'x'`、数・文字列は `numeric constant`・`string constant`。「`;`・`)`・`]` がない」は前の字句の直後（前の行）で、それ以外（`while`・`case` の `:`・宣言の終わり）は次の字句の位置で知らせる。`; did you mean …?` は比べない
- 構文エラーは、lezer が誤りを見つけたら、まず文の形を gcc と同じ順で読む（`src/engine/structure.js`。ADR-001 の Phase 2 の追記）。正しいプログラムを誤りとしないことは `tests/structure.test.js`
- **gcc は関数の引数を右から評価する**。エンジンは左から（未規定。ADR-003）。比較のテストに、順序に頼るプログラムを入れない
- 関数の中の `static` の変数は、ブロックごとの「残るスコープ」に置き、`main` の前に初期化する（宣言の行では止まらない。gdb と同じ）。gdb との比較にも入れた（ADR-002 の追記）
- gdb で変数の状態を比べるとき：`-ftrivial-auto-var-init=pattern` と `MALLOC_PERTURB_=1` で未初期化を 0xFE にして `?` と読む。見える変数は「宣言の行を通ったもの」。libc の中に入ったら `finish`。テストケースは 1 行 1 文で書く（`tests/tools/trace_states.py` の先頭）
- `printf` の書式は `tests/format.test.js` が乱数で作った約 3,000 個の指定を glibc と比べる。NaN は x86 では計算の結果が負の NaN なので、エンジンはいつも `-nan` と書く（`-(0.0/0.0)`・`fabs`・`NAN` は本物が `nan` で違う。ADR-002 の追記）
- gcc が警告だけで通すが、エンジンが止めるもの（gcc 14 でエラーになったもの・書式の型の違いなど結果が決まらないもの）は `tests/stricter/` に置き、gcc の警告（`-Wall -pedantic`）と行・文面を比べる。意味の決まっている警告（`if (x = 1)`・使わない変数）は止めない。gcc は通すがまだ対応していない構文は `tests/unsupported/`（ADR-004 の Phase 2 の追記）
