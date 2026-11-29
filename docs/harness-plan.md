# ハーネスエンジニアリングの計画（2026-11-27 初版。段階 A〜C は 2026-11-27 に済み）

[agentic-coding-notes の 07 章](../../agentic-coding-notes/docs/agentic-coding/07-engineering-layers.md) のハーネスの層の要件 H1〜H4 を、CppVisualizer で満たすための計画。

| 要件 | 内容 |
|---|---|
| **H1** | エージェントが道具で行動し、結果を見て次の手を決められる |
| **H2** | 正しさを機械で判定する仕組み（テスト・オラクル）を、エージェント自身が回せる |
| **H3** | 守らせたいルールを、文章ではなく仕組み（権限・hooks・CI）で強制する |
| **H4** | 失敗が起きたら、指示ではなくハーネスの側を直す |

範囲は CppVisualizer と、ここから操作する兄弟リポジトリ（共通コア・画面の作業ブランチ）。授業で運用中のリポジトリ（JSInterpreter・JSVisualizer の main、BhvVisualizer）は、**触らせない仕組みを置く**だけで、変更はしない。

## 1. いまの状態（2026-11-27 の点検）

| 要件 | 判定 | 根拠 |
|---|---|---|
| H1 | 満たす（穴あり） | Claude Code で編集・実行し、`scripts/capture-spike.mjs` で画面を撮って見ている。ただし、Phase 1 で使った「JS・Python・Java の画面が変わらないことの比較」「1 つの場面のスクリーンショット」は、その場で一時ディレクトリに書いたスクリプトで、リポジトリに残っていない。環境（gcc・gdb・兄弟の worktree のタグ）が整っているかを確かめる手段もない |
| H2 | 満たす（厚い） | gcc・gdb との比較（出力・エラーの文面・変数の状態の変化・演算子の優先順位）、UBSan、`coverage:check`、`test:dom`、ADR の例のテスト。**穴**：C の画面の正しさ（矢印がどこを指すか）は、人がスクリーンショットを見て判定している。`printf` の書式の大量比較がない |
| H3 | **満たさない** | CI がない。hooks はユーザー全体の 1 つ（公開リポジトリに入れない語）だけ。次のルールはすべて CLAUDE.md の文章だけ：コミットの前に `coverage:check`・`test:dom`、push・タグの push は確認を取る、運用中の main に触らない、画面を変えたら JS・Python・Java が変わらないことを確かめる、ADR の例にテストを付ける |
| H4 | 部分的 | 失敗からテストやスクリプトを直した例はある（下の表）。しかし、その記録は報告書や CLAUDE.md の文章に散らばり、「失敗したらハーネスを直す」という手順そのものも文章 |

このプロジェクトで起きた失敗と、そのときの直し方：

| 失敗 | 直し方 | 種類 |
|---|---|---|
| 優先順位のテストが、シフトと `+` の入れ替えを見逃した（2026-11-26） | 生成を直した。わざと壊して確かめた 12 通りは**手で流しただけ** | ハーネス（半分） |
| gdb の比較で、宣言の前の変数・libc の中で止まる（11-26） | `trace_states.py` を直した | ハーネス |
| カバレッジの「古い登録」が測り方のぶれで失敗（Java、11-26） | `coverage-check.mjs` を直した | ハーネス |
| 画面の比較を流している途中でコードを直し、古いビルドを比べていた（11-27） | 気づいて手で止め、やり直した | **指示（人・エージェントの注意）だけ** |
| `pkill -f` の型が自分のシェルにも当たった（11-27） | プロセス番号で止め直した | **注意だけ** |
| `&&` の途中で失敗し、ファイルがリポジトリの直下に書かれた（11-26） | 手で移した | **注意だけ** |

## 2. 方針

1. **CLAUDE.md の文章のルールを、1 つずつ仕組みに置き換える**。置き換えたら、CLAUDE.md の文章は「何が強制しているか」を指す 1 行にする（文章と仕組みが二重に食い違わないように）
2. **仕組みはリポジトリに置き、git で共有する**（`.claude/settings.json`・`.claude/hooks/`・`.github/workflows/`・`scripts/`）。ユーザー全体の設定（`~/.claude/`）には置かない
3. **止める仕組みは、何をすれば通れるかを言う**（「`npm run coverage:check` を流してください」）。エージェントが自分で通れるようにする（H2 と組み合わせる）
4. **重い確認（`test:dom` 約 5 分、兄弟の画面の比較 約 1 時間）は、結果を「どのソースで確かめたか」の印（作業ツリーの内容のハッシュ）として残し**、コミット・タグの前に印を照らし合わせる。毎回流し直させない
5. **ハーネスを変えたら、ADR と同じ形で記録する**（`docs/harness/HAR-NNN-*.md`。H4）

## 3. 作業項目

### 3.1 H1：エージェントが使う道具を、リポジトリに置く

| # | 作るもの | 中身 |
|---|---|---|
| 1-1 | `scripts/doctor.mjs`（`npm run doctor`） | 環境の点検：gcc・gdb・Python の gdb の API、Playwright のブラウザ、兄弟の worktree（`../JSInterpreter-core`・`../JSVisualizer-multilang`）があり、CLAUDE.md に書いたタグ以降か、`node_modules` のリンク先。足りなければ直し方を表示 |
| 1-2 | `scripts/shot.mjs` | 1 つの場面のスクリーンショット：`node scripts/shot.mjs <サンプル> --human 6 --tab memory -o 出力.png`（Phase 1 で一時的に書いた `shot-swap.mjs` を一般化） |
| 1-3 | `scripts/check-siblings.mjs` | 画面（JSVisualizer の作業ブランチ）を変えたときに、JS 版・Python 版・Java 版の画面が変わらないことの比較を 1 本にする（Phase 1 で使った `capture-js-dom.mjs` の 2 回の実行と比較、`site-dom-compare.mjs`）。比べる相手は、最後のタグ。**途中で JSVisualizer のソースが変わったら失敗にする**（1 節の表の 4 つ目の失敗） |

確かめ方：新しいセッションのエージェントが、文書の手順だけで 1-1〜1-3 を使えること（`docs/harness/README.md` に使い方を書く）。

### 3.2 H2：機械で判定できる範囲を広げる

| # | 作るもの | 中身 |
|---|---|---|
| 2-1 | `tests/ui/*.test.js`（ブラウザで画面を開くテスト） | C の画面の正しさを機械で判定する：`swap` の中で `p` の行が `main` の `x` を指す（`data-ref-var="1|x"`）、`p = &a[2]` が `a` の 2 番のマスを指す、関数の配列がフレームの中にある、解放した箱が薄い。ADR-005 の例をそのまま画面のテストにする |
| 2-2 | `scripts/mutation-check.mjs` | テストが誤りを見つけられるかの確認（優先順位の表の入れ替えなど 12 通り。いまは手で流した）を、スクリプトにする。テストを変えたときに流す |
| 2-3 | `tests/format.test.js` | `printf` の書式（`%d`・`%f`・`%e`・`%g`・幅・精度・フラグ）を、乱数と境目の値で gcc と大量に比べる（JavaVisualizer の同名のテスト） |
| 2-4 | `tests/docs.test.js` | 文書の約束を機械で調べる：「利用者に見える例」のある ADR には、`adr-examples.test.js` に同じ番号のテストがある。Phase の表で「済み」の Phase には報告書がある。CLAUDE.md が指すファイル・スクリプトが実在する |

確かめ方：それぞれ、わざと壊して失敗することを一度確かめる（2-2 に入れる）。

### 3.3 H3：ルールを仕組みで強制する

| # | ルール（いまは CLAUDE.md の文章） | 仕組み |
|---|---|---|
| 3-1 | push・タグの push・デプロイは確認を取る | `.claude/settings.json` の権限で `git push`・`gh workflow run`・`gh release` を **ask**（毎回、人が許可する） |
| 3-2 | JSInterpreter・JSVisualizer・BhvVisualizer の main に触らない | PreToolUse の hook：`../JSVisualizer`・`../BhvVisualizer`・`../JSInterpreter`（main・master の worktree）のファイルの書き換え（Edit・Write）と、そこでの `git commit`・`git push`・`git checkout`・`git merge` を **止める**。作業ブランチの worktree（`-core`・`-multilang`）は通す |
| 3-3 | `src/` を変えたら、コミットの前に `coverage:check` | `coverage:check` が、通ったときに印（`src/`・`tests/` の内容のハッシュ）を `.harness/` に書く。PreToolUse の hook：`git commit` のとき、`src/` か `tests/` を含むのに印が今の内容と合わなければ止める |
| 3-4 | エンジン・言語プロファイルを変えたら、コミットの前に `test:dom` | 3-3 と同じ印の仕組み（`src/engine/`・`src/lang/` を含むコミット）。違いが出たときは、違いの一覧を印に残し、コミットのメッセージに「test:dom：意図した違い N 件」を書くことを求める |
| 3-5 | 画面（JSVisualizer の作業ブランチ）を変えたら、JS・Python・Java が変わらないことを確かめてからタグを付ける | 1-3 の `check-siblings.mjs` が印を書く。hook：`../JSVisualizer-multilang` での `git tag` を、印が今の内容と合わなければ止める |
| 3-6 | テスト・カバレッジが通っていないものを main に入れない | **CI**（`.github/workflows/ci.yml`）：push・プルリクエストで `npm run coverage:check`（gcc はランナーにある。gdb は apt で入れる。兄弟リポジトリはタグで取得。JavaVisualizer と同じ形）。公開（Pages）は Phase 4 で足す |
| 3-7 | `pkill -f`・`rm -rf` の危ない使い方（1 節の表） | PreToolUse の hook：`pkill -f`・`killall` を止め、「プロセス番号で止める」と言う。リポジトリの外の `rm -rf` は ask |

hook はすべて `.claude/hooks/*.py` に置き、**止めた理由と、通るためにすること**を返す。hook そのもののテスト（入力の JSON を与えて、止める・通すを確かめる）を `tests/harness.test.js` に置く。

確かめ方：CLAUDE.md の「作業上の注意」「テスト」の各ルールに、強制している仕組みの名前が付いている（付けられないものは「文章のまま」と明記）。2-4 の `docs.test.js` で、その対応表の仕組みのファイルが実在することを調べる。

### 3.4 H4：失敗をハーネスの変更につなげる

| # | 作るもの | 中身 |
|---|---|---|
| 4-1 | `docs/harness/`（ハーネスの変更記録） | `HAR-NNN-*.md`：起きた失敗、指示で済ませずに変えた仕組み、その仕組みが失敗を止めることの確かめ方。1 節の表の 6 件を最初の記録にする |
| 4-2 | 失敗を記録する手順 | 失敗（テストの見逃し・誤った前提・危ない操作）が起きたら、その回のうちに HAR を書き、仕組みを直す。CLAUDE.md には「指示を足すだけで済ませない。HAR を書く」の 1 行だけ置く |
| 4-3 | ふりかえりの点検 | Phase の報告書に「ハーネスの変更」の節を足し、その Phase の HAR を並べる。`docs.test.js` で、HAR が指す仕組みのファイルが実在することを調べる |

確かめ方：1 節の表の「注意だけ」の 3 件が、すべて HAR と仕組み（3-7・1-3・hook）になっている。

## 4. 進め方

| 段階 | 内容 | 完了の判定 |
|---|---|---|
| **A** | H3 の土台：3-1（権限）・3-2（運用中の main を守る hook）・3-6（CI）・3-7、hook のテスト、4-1 の最初の記録 | CI が通る。hook のテストが通る。運用中の main への書き換えが止まることを、hook のテストで確かめる。**済み（2026-11-27）**：hook 2 つ・権限・CI・`tests/harness.test.js`・HAR-001〜007。作る途中で、hook が hook を直すコマンドを止め（HAR-005 追記）、直下のテストが残っていた `a.out` を見つけた（HAR-006） |
| **B** | 印の仕組み：3-3・3-4・3-5 と、1-3 の `check-siblings.mjs` | 印のないコミット・タグが止まり、印を作れば通ることをテストで確かめる。**済み（2026-11-27）**：`harness-stamp.mjs`・`commit-gate.py`・`check-siblings.mjs`。本物の操作で確かめて、同じコマンドの中の書き換えを見逃す穴を見つけて直した（HAR-010）。`check-siblings.mjs` を最新のタグ（multilang-2026.11.27）と同じ中身で流し、JS 3,050 件・Python 1,917 件・Java 2,130 件がすべて同じで印が書かれた |
| **C** | H1・H2 の道具：1-1・1-2・2-1・2-2・2-4 | 新しい道具が `docs/harness/README.md` から使え、2-2 で 2-1 が壊れたコードを見つけることを確かめる。**済み（2026-11-27）**：`npm run doctor`・`scripts/shot.mjs`・`tests/ui-memory.test.js`（画面の DOM）・`npm run mutation:check`（22 通り。最初に 1 通りの見逃しを見つけてテストを直した）・`tests/docs.test.js` |
| **D** | 2-3（書式の大量比較）は、Phase 2 の作業項目と重なるので、Phase 2 で行う | |

A〜C は Phase 2 の前に行う（Phase 2 から、強制された状態で作業する）。各段階で HAR とテストを足し、段階ごとにコミットする。

## 5. 決めてほしいこと

| # | 論点 | 案 |
|---|---|---|
| 1 | 仕組みの置き場所 | リポジトリの `.claude/settings.json`（git で共有）。個人ごとの設定は `.claude/settings.local.json`（いまどおり git に入れない） |
| 2 | push を ask にするか、hook で止めるか | ask（人が許可すれば通る。「お願いします」と言われた回は、そのまま許可してもらう） |
| 3 | コミットの前の `test:dom`（約 5 分）を強制するか | エンジン・言語プロファイルを変えたコミットだけ強制。テストやドキュメントだけのコミットは対象外 |
| 4 | CI で gdb の比較まで流すか | 流す（gdb は apt で入る。1 本 1〜2 秒、全体で 1 分ほど） |
| 5 | 範囲を他のリポジトリに広げるか | まず CppVisualizer で作り、うまくいったものを JavaVisualizer・PyVisualizer に写す（07 章の 3.2 節の、BhvVisualizer・JSVisualizer の CI は別に計画する） |

## 6. 結果（2026-11-27）

段階 A〜C を済ませた。H1〜H4 の状態：

| 要件 | 判定 | 根拠 |
|---|---|---|
| H1 | 満たす | 道具（`npm run doctor`・`scripts/shot.mjs`・`scripts/check-siblings.mjs`・`npm run mutation:check`）がリポジトリにあり、使い方は [harness/README.md](harness/README.md)。CI の失敗の中身もログで見える（HAR-008） |
| H2 | 満たす | gcc・gdb・UBSan との比較に加え、C の画面の正しさ（矢印の元と先）もブラウザの DOM で機械が判定する（`tests/ui-memory.test.js`）。テストが誤りを見つけられるかも機械で確かめる（`mutation:check`、22 通り。Phase 2 で 32 通り、Phase 3 で 34 通り） |
| H3 | 満たす（範囲は [harness/README.md](harness/README.md) の表） | hooks 3 つ（運用中の main・危ないコマンド・コミットとタグの前の印）、権限、CI。文章のまま残ったルールは README に明記 |
| H4 | 満たす | 失敗を HAR-001〜011 に記録し、どれも仕組み（テスト・スクリプト・hook・CI）を直した。仕組みを入れる途中で起きた失敗（hook が hook を直すコマンドを止めた、コミットの hook の穴、テストの見逃し）も、同じ手順で記録した |

段階 D（`printf` の書式の大量比較）は Phase 2 で行う。ほかのリポジトリ（JavaVisualizer・PyVisualizer）に写すかは、Phase 2 で使ってから決める（5 節の 5）。
