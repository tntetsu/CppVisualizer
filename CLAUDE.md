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

**現在のステータス**: リポジトリを作った（2026-11-26）。**Phase 0（スパイク）の前**。まだコードはない。次にやることは [docs/handoff.md](docs/handoff.md) の「次のセッションの最初にやること」。

## 関連リポジトリ

| リポジトリ | 役割 | CppVisualizer との関係 |
|---|---|---|
| [../JavaVisualizer](../JavaVisualizer) | Java 版（いちばん新しい先行例） | **第一の手本**。構成・テスト・スクリプト・CI・文書の作りは、JavaVisualizer のものを写して C/C++ 用に直す（下の「JavaVisualizer の手本」） |
| [../PyVisualizer](../PyVisualizer) | Python 版（最初の先行例） | 多言語化の全体の計画（`docs/multilang-plan.md`）と、JS 版の画面の比較（`scripts/capture-js-dom.mjs`）がある |
| [../JSInterpreter](../JSInterpreter) | JS のインタプリタ | 共通コア `js-interpreter/core` を使う（作業ブランチ `feature/interp-core`、worktree `../JSInterpreter-core`） |
| [../JSVisualizer](../JSVisualizer) | JS 版のサイト（画面とビュー） | 画面を言語プロファイルで共有する（作業ブランチ `feature/multilang`、worktree `../JSVisualizer-multilang`） |
| [../BhvVisualizer](../BhvVisualizer) | 学習ログの収集・分析（Firebase） | 授業で本番稼働中。学期中は触らない |

## リポジトリ全体の地図

Visualizer のファミリーと、その記事・論文・ノートのリポジトリの一覧・作った順番・依存と参照の関係は、[../agentic-coding-notes/docs/projects-map.md](../agentic-coding-notes/docs/projects-map.md)（非公開）にまとめている。ここには写さず、このリポジトリに要る依存先だけを書く。新しいリポジトリを作ったら、地図に 1 行足す。

## 作業上の注意

### 授業で本番稼働中のリポジトリ

JSVisualizer と BhvVisualizer は「ソフトウェア基礎論」（2026-09-30〜2027 年 1 月）で本番稼働中。BhvVisualizer は JSVisualizer の公開版を `<iframe>` で埋め込んでいるため、JSVisualizer の main への push はその日のうちに学生の画面を変える。

- JSInterpreter・JSVisualizer・BhvVisualizer の **main には触らない**。マージは学期後（2027 年 2 月以降）で、その前に必ず確認を取る
- 画面（JSVisualizer）・共通コア（JSInterpreter）に C/C++ のために足すもの（ポインタの矢印・アドレス・未初期化の値・構造体の表示など）は、**作業ブランチ**（worktree の `../JSVisualizer-multilang`・`../JSInterpreter-core`）に足す。足したら、次の 3 つが変わらないことを確かめる：JS 版の画面（PyVisualizer の `scripts/capture-js-dom.mjs` で、変更前後のビルドの画面の HTML を比べる）、Python 版（PyVisualizer のテスト）、Java 版（JavaVisualizer の `npm test` と `npm run test:dom`）
- 作業ブランチに push しても、JSVisualizer のデプロイは動かない（デプロイは main への push だけ）
- **土台の参照はタグで固定する**（[multilang-plan.md](../PyVisualizer/docs/multilang-plan.md) 3.1 節）。2026-11-26 時点の最新は、JSInterpreter の `multilang-core-2026.11.25.2`・`multilang-master-2026.11.25.2`、JSVisualizer の `multilang-2026.11.26.2`。作業ブランチに C/C++ のための変更を足したら、新しいタグを付けて、このリポジトリの CI の参照を上げる（同じ日に 2 つ目を付けるときは `.2`）。JavaVisualizer・PyVisualizer の参照は、それぞれの都合で上げる
- 手元の開発は、兄弟ディレクトリの worktree を `file:` で参照する（`package.json`）

### 確認を取ること

- push、GitHub のリポジトリの作成・公開設定の変更、タグの push、デプロイにつながる操作は、実行する前に確認を取る（「コミット・プッシュ・公開をお願いします」と言われたら、その回の分は進めてよい）
- 計画・方針を変えたら [docs/development-plan.md](docs/development-plan.md) とこのファイルのステータスを更新する

### ドキュメント

- ドキュメントは日本語で書く（初学者にも分かる平易な日本語。英語のマニュアル・README は別に用意する）
- 設計上の決定は `docs/adr/ADR-NNN-*.md` に記録する（JSVisualizer・PyVisualizer・JavaVisualizer と同じ流儀）
- Phase ごとに報告書（`docs/phaseN-report.md`）を書く（JavaVisualizer の `docs/phase0-report.md`〜`phase5-report.md` と同じ形）

### テスト

- テストは Node 標準の `node:test` を使う（ES modules のまま追加の設定なしで動く）
- **C/C++ の意味の正しさは、本物の処理系と比べるテストで確認する**：同じプログラムを `gcc`・`g++` でもコンパイル・実行し、(1) 出力と終了のしかた、(2) 変数の状態の変化の列を比べる。(2) は `gdb` で取り出す（Phase 0 で作る。JavaVisualizer の `tests/tools/TraceStates.java`（JDI）に当たる）。**比べるのは未定義動作のないプログラムだけ**。未定義動作は、検出して説明することをテストする
- **利用者に見える ADR には例とテストを付ける**：画面やステップ実行で何が表示される／されないかを決める・直す ADR には、利用者に見える例（入力のプログラムと「表示される／されない」）を実装用語なしで書き、同じ例をテストにする（テスト名に ADR 番号。`tests/adr-examples.test.js`）。テストは、直す前のコードで失敗することを確かめてから足す
- **エラーメッセージ**：日本語は初学者向けの説明、英語表示では本物の処理系（`gcc`・`g++`）と同じ文面。エラーを作る場所で日本語と英語を対にし、訳し漏れを、エンジンのソースからメッセージを集めて検出するテストを最初から作る（JavaVisualizer の `tests/messages-en.test.js`）
- **ルーチン**（JavaVisualizer で決めたもの。Phase 0 の途中から、スクリプトを写して始める）：
  - `src/` を変えたら、コミットの前に `npm run coverage:check` を流す。テストが通っていない行のうち、理由（`tests/coverage-allowlist.json`）のないものが出たら、(1) 届く行ならテストを足す（本物と比べられるものは比較のケースに、比べられないものは決めた形のテストに）、(2) 届かない守りの行なら理由を書いて登録する。CI もこれで流す
  - エンジン（トレースの形）か言語プロファイル（画面への見せ方）を変えたら、コミットの前に `npm run test:dom`（HEAD と作業中のソースで、全サンプル × 全タブの表示を比べる）を流し、出た違いが意図どおりかを読む

## JavaVisualizer の手本

同じ役割のものは、JavaVisualizer の作りに合わせる（ファイルを写して C/C++ 用に直すのが早い）。対応表と、写すときの注意は [docs/handoff.md](docs/handoff.md) の 3 節。

## コマンド（Phase 0 で作る。予定）

```bash
npm install                     # 兄弟ディレクトリに ../JSInterpreter-core・../JSVisualizer-multilang が必要（file: 依存）
npm test                        # 全テスト（本物との比較に gcc・g++・gdb が必要）
npm run coverage:check          # カバレッジの抜けの確認
npm run test:dom                # 画面の回帰テスト（HEAD と作業中のソースを比べる）
node scripts/build.mjs --serve  # ビルドして確認（ポートは 8125 を使う。Python は 8123、Java は 8124）
node scripts/run.mjs main.c     # エンジンだけで実行
gcc -std=c17 -Wall main.c && ./a.out   # 本物で実行（比較の正解。オプションは Phase 0 で決める）
```
