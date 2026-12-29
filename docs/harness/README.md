# ハーネス（エージェントが動く環境）の記録

CppVisualizer のハーネス（テスト・オラクル・hooks・権限・CI・スクリプト）と、その変更の記録。計画は [harness-plan.md](../harness-plan.md)。

## ルールと、それを強制している仕組み

CLAUDE.md のルールのうち、仕組みで強制しているもの。仕組みを足したら、ここと CLAUDE.md の該当の行を直す（CLAUDE.md の行は、仕組みを指す 1 行にする）。

| ルール | 仕組み | 確かめているテスト |
|---|---|---|
| JSInterpreter・JSVisualizer・BhvVisualizer（運用中）の main を書き換えない | PreToolUse の hook [`.claude/hooks/protect-production.py`](../../.claude/hooks/protect-production.py)：そのファイルの Edit・Write と、書き換えるコマンドを止める（HAR-007） | `tests/harness.test.js` |
| push・タグの push・公開につながる操作は、確認を取る | `.claude/settings.json` の `permissions.ask`（`git push` など）と、hook [`.claude/hooks/command-guard.py`](../../.claude/hooks/command-guard.py)（`git -C x push` の形も拾う） | `tests/harness.test.js` |
| `pkill -f`・`killall` を使わない（自分のシェルに当たる） | hook `command-guard.py` が止める（HAR-005） | `tests/harness.test.js` |
| 共有のリポジトリ（agentic-coding-notes・作業ブランチの worktree）で、ほかのセッションの未コミットの変更を自分のコミットに入れない | hook `command-guard.py` が、このリポジトリの外での `git add -A`・`git add .`・`git add <ディレクトリ>`・`git commit -a` を止める（HAR-029、台帳 XR-013） | `tests/harness.test.js` |
| リポジトリと一時ディレクトリの外を `rm -r` で消さない | hook `command-guard.py` が人に確かめる | `tests/harness.test.js` |
| リポジトリの直下に、決まったもの以外を置かない | テスト（HAR-006） | `tests/harness.test.js` |
| テストが通り、通っていない行に理由がある状態で main に入れる | CI（[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)。push・プルリクエストで `npm run coverage:check`、gcc・gdb との比較を含む） | `tests/harness.test.js`（CI の参照するタグと CLAUDE.md の一致） |
| `src/`・`tests/`・`samples/` を変えたら、コミットの前に `npm run coverage:check` を通す | `coverage:check` が通ると印（`.harness/coverage.json`、確かめたファイルの中身のハッシュ）を書き、hook [`.claude/hooks/commit-gate.py`](../../.claude/hooks/commit-gate.py) が `git commit` の前に照らし合わせる | `tests/harness.test.js` |
| エンジン・言語プロファイル・サンプルを変えたら、コミットの前に `npm run test:dom` を流し、違いを読む | `test:dom` が全サンプルを比べ終わると印（`.harness/test-dom.json`、表示が変わったサンプルの数も）を書き、`commit-gate.py` が照らし合わせる。表示が変わったときは、コミットのメッセージに「test:dom」と意図した違いを書かないと通さない | `tests/harness.test.js` |
| 画面（JSVisualizer の作業ブランチ）を変えたら、JS・Python・Java・C・C++・Go の画面の違いが、意図して認めた違いだけであることを確かめてからタグを付ける | [`scripts/check-siblings.mjs`](../../scripts/check-siblings.mjs)（ふだんは JS 版と、変更が使う機能を持つ言語だけ。HAR-015）が `--all` で、違いがない・または認めた違いの一覧（`scripts/siblings-accepted.json`。前と後の表示のハッシュ）に載った違いだけなら印（`.harness/siblings.json`）を書き、`commit-gate.py` が `../JSVisualizer-multilang` での `git tag` の前に照らし合わせる。JS 版の比べる相手は相手のタグの `build:interp` のエンジンで作る。印の対象は画面のソース・JS のエンジン・一覧。比べている途中でそれらが変わったら失敗にする（HAR-004・HAR-039） | [`tests/siblings.test.js`](../../tests/siblings.test.js)・`tests/harness.test.js` |
| 確認の途中でソースが変わったら、確かめたことにしない | `coverage:check`・`test:dom`・`check-siblings.mjs` は、始まりと終わりのハッシュが違えば印を書かない（HAR-004） | — |
| テスト・hook・ソースを変えたら、わざと壊したコードをテストが見つけることを確かめる（わざと壊す確認・mutation。テストを弱めない） | [`scripts/mutation-check.mjs`](../../scripts/mutation-check.mjs)（`npm run mutation:check`）が、表に書いた壊し方（2026-12-08 時点で 144 通り）のうち、前に通ってから壊し方・壊すファイル・テストのファイルが変わった通りだけを流し、見つけた通りの鍵を印（`.harness/mutation.json`）に書く。`commit-gate.py` がコミットするファイルに関わる通りの印を照らし合わせる。全部の通り（`--all`）は高々 1 日 1 回、人の手で流し、1 日以上たったら SessionStart の hook が知らせる（HAR-001・HAR-010・HAR-036） | `tests/harness.test.js` |
| 利用者に見える例のある ADR には、例のテストを付ける。済みの Phase には報告書。文書が指すファイルは実在する | テスト。文書を変えたコミットの前に、`commit-gate.py` がその場で流す（HAR-022） | [`tests/docs.test.js`](../../tests/docs.test.js) |
| C の画面（矢印の元と先・箱の置き場所）が ADR-005 のとおり | ブラウザで開いて DOM を確かめるテスト（人がスクリーンショットを見る代わり） | [`tests/ui-memory.test.js`](../../tests/ui-memory.test.js) |
| エラーの日本語と英語（gcc の文面）を対にする | テスト | `tests/messages-en.test.js` |
| 他のリポジトリに回した課題を、報告書に書くだけで終わらせない | 台帳 `../agentic-coding-notes/cross-repo/`（1 件 1 ファイル）。SessionStart の hook [`.claude/hooks/cross-repo-ledger.py`](../../.claude/hooks/cross-repo-ledger.py) が、関係する「まだ」の項目を見せる。報告書・ADR の「残った課題」「影響」で他のリポジトリに触れる行は台帳の番号を書く（HAR-016） | `tests/docs.test.js`・`tests/harness.test.js` |
| 利用者が「次のセッションで続きができるようにして」と言わずにセッションを終えても、次のセッションで続きができる | Stop の hook [`.claude/hooks/handoff-gate.py`](../../.claude/hooks/handoff-gate.py)：応答を終える所で、引継ぎ（`docs/handoff.md`）が最後の変更（引継ぎに触れないコミット・作業中のファイル）より古ければ、終わらせずに引継ぎを書かせる（HAR-020）。読む側は、SessionStart の hook [`.claude/hooks/handoff-show.py`](../../.claude/hooks/handoff-show.py) が「0. 最新」の節をセッションの始まりに見せる（HAR-027） | `tests/harness.test.js` |
| 同じことを書いた文書のうち、どれが正かを決め、写しを古くしない。引継ぎ・CLAUDE.md を、毎回読むべき今のことだけに保つ | [`docs/sources-of-truth.md`](../sources-of-truth.md)（事柄ごとの正と写し）。ADR の写し（README・マニュアル・開発計画書・CLAUDE.md）に「反映済みの印」を書き、最新の ADR と違えば失敗する。引継ぎは「0.」の節 1 つ・80 行まで（過去の分は `docs/handoff-history.md`）、CLAUDE.md のステータスは 600 字まで（HAR-021） | `tests/docs.test.js` |
| マニュアルの画像・ページの中のリンクが切れていない。日本語版と英語版の節と画像がそろっている。サンプルの数が合っている | テスト（Phase 4） | [`tests/manual.test.js`](../../tests/manual.test.js) |
| 本物の処理系と同じに動く | テスト（gcc・gdb・UBSan と比べる） | `tests/oracle.test.js` ほか |

**わざと壊す確認（mutation）について**：ミューテーションテスト（mutation testing）の考え方で、テストされる側のコードをわざと壊し、テストが失敗する（誤りを見つける）ことを確かめる。テストの強さを確かめるもので、入力を変えて試すものではない。一般のミューテーションテストの道具（Stryker・PIT など）は、決まった規則でコード全体から壊し方を機械的に大量に作り、見つけた割合（スコア）を出す。このリポジトリのものは、過去の不具合・ADR の決定など、見張り続けたい誤りを人が 1 つずつ選んで表（`scripts/mutation-check.mjs` の `MUTATIONS`）に書き、壊し方ごとに見つけるはずのテストを決めておき、1 つでも見逃したら失敗にする。網羅的なものではない。文書では「わざと壊す確認（mutation）」のように両方を書く

**まだ文章だけのルール**：ドキュメントを日本語の平易な文で書く、計画を変えたら開発計画書の表を直す（ADR を足したときの写しの追いつきは HAR-021 で仕組みにした）、ADR の例のテストは「直す前のコードで失敗することを確かめてから足す」（機械で確かめにくいもの）。

## ハーネスの変更の記録（HAR）

失敗が起きたら、指示を足すだけで済ませず、ハーネス（テスト・スクリプト・hooks・CI）の側を直し、ここに記録する（[harness-plan.md](../harness-plan.md) 3.4 節）。形は ADR と同じ：起きた失敗、変えた仕組み、その仕組みが失敗を止めることの確かめ方。

| HAR | 失敗・きっかけ | 仕組み | 状態 |
|---|---|---|---|
| [001](HAR-001-precedence-blind-spot.md) | 優先順位のテストが、シフトと `+` の入れ替えを見逃した | 生成の修正。わざと壊す確認のスクリプト化（2-2） | 生成は済み。スクリプトは段階 C |
| [002](HAR-002-gdb-visibility.md) | gdb の比較で、宣言の前の変数・libc の中で止まる | `tests/tools/trace_states.py` | 済み |
| [003](HAR-003-coverage-stale-flake.md) | カバレッジの「古い登録」が、測り方のぶれで失敗 | `scripts/coverage-check.mjs` | 済み |
| [004](HAR-004-stale-build-compare.md) | 画面の比較の途中でコードを直し、古いビルドを比べていた | `scripts/check-siblings.mjs`、印の始まりと終わりのハッシュ、`commit-gate.py` | 済み |
| [005](HAR-005-pkill-own-shell.md) | `pkill -f` が自分のシェルにも当たった | hook `command-guard.py` | 済み |
| [006](HAR-006-stray-files-in-root.md) | コマンドの途中の失敗で、ファイルがリポジトリの直下に書かれた | テスト（リポジトリの直下） | 済み |
| [007](HAR-007-protect-production.md) | 「運用中の main に触らない」が文章のルールだけだった | hook `protect-production.py` | 済み |
| [008](HAR-008-ci-failure-invisible.md) | CI でテストが失敗しても、どのテストかが分からなかった | `scripts/coverage-check.mjs` が失敗したテストを表示する | 済み |
| [009](HAR-009-local-only-file.md) | 手元にだけあるファイル（`web/interpreter.bundle.js`）に、テストが頼っていた | CI の手順、CI のタグと CLAUDE.md の一致のテスト、`npm run doctor`（段階 C） | CI は済み |
| [010](HAR-010-commit-gate-timing.md) | 同じコマンドの中で書き換えてからコミットすると、コミットの hook が変更を見られなかった | `commit-gate.py` が、書き換えとコミットを 1 つのコマンドにすることを止める | 済み |
| [011](HAR-011-gate-test-masking.md) | 確認が重なる hook のテストで、1 つの確認が働いているかを区別できなかった（わざと壊す確認で 2 回見つけた） | 確認ごとに、その確認だけが止める例を置く。`mutation:check` をテスト・hook の変更の前に求める | 済み |
| [012](HAR-012-overlay-staged-moves.md) | わざと壊す確認が、ステージした移動（`git mv`）・追加・削除を作業ツリーに写していなかった | `scripts/lib/worktree-overlay.mjs` | 済み |
| [013](HAR-013-lazy-diagram-flake.md) | 画面の回帰テストが、あとから描かれる実行トレースの図のせいで、偽の違いを報告した | `scripts/lib/page-snapshot.mjs` | 済み |
| [014](HAR-014-shot-default-output.md) | 場面の撮影が、誤った引数（`--help`）でもリポジトリの直下に画像を書いた | `scripts/shot.mjs`（引数を先に確かめる・既定の出力先を一時ディレクトリに） | 済み |
| [015](HAR-015-faster-screen-compare.md) | 兄弟の画面の比較に 1 時間かかっていた（場面ごとに決まった 600 ms 待ち・同じ処理を 3 つの道具に写していた） | `scripts/lib/dom-capture.mjs`（表示が落ち着くまで待つ）・`js-dom-compare.mjs`・`sibling-select.mjs`（比べる言語を選ぶ） | 済み |
| [016](HAR-016-cross-repo-ledger.md) | 他のリポジトリに回した課題が報告書の一文で終わっていた。hook が heredoc のコミットのメッセージを読んでいなかった | 台帳（`../agentic-coding-notes/cross-repo/`）・SessionStart の hook `cross-repo-ledger.py`・`tests/docs.test.js` の決まり、`commit-gate.py` の修正 | 済み |
| [017](HAR-017-esbuild-server-left-running.md) | 画面の回帰テストが終わったあとも esbuild の配信のサーバーが残り、ポートとパイプを握って `npm run test:dom \| tail` が終わらなかった | `capture-dom.mjs`・`site-dom-compare.mjs`・`js-dom-compare.mjs` が抜ける前にサーバーを止める、`tests/harness.test.js` | 済み |
| [018](HAR-018-unsequenced-calls-in-cases.md) | 本物と比べるケースに、引数の中で 2 つの関数を呼ぶ式（評価の順が未規定）を 2 度書き、gdb との比較が失敗した | `tests/eval-order.test.js`（比べるプログラムの構文木を調べる） | 済み |
| [019](HAR-019-manual-language-drift.md) | マニュアルの日本語版だけ、「まだ使えないもの」の直し漏れが残ったまま公開した | `tests/manual.test.js`（使える範囲の表の各行のコードが日本語版と英語版で同じ） | 済み |
| [020](HAR-020-handoff-at-session-end.md) | 引継ぎは、利用者が頼んだときや Phase の終わりにしか書いておらず、頼まずにセッションを終えると続きができなかった | Stop の hook `handoff-gate.py`・`tests/harness.test.js` | 済み |
| [021](HAR-021-sources-of-truth.md) | 引継ぎ（357 行・過去の節 15 個）と CLAUDE.md のステータス（2,179 字）が経緯で膨らみ、毎回読む文書に古い手順が混じっていた。写しの文書がどの決定まで追いついたかが分からず、日本語マニュアルの直し漏れを公開した（HAR-019） | `docs/sources-of-truth.md`・反映済みの印・`docs/handoff-history.md`・`tests/docs.test.js` | 済み |
| [022](HAR-022-docs-only-commit.md) | 文書だけのコミットでは hook が何も確かめず、文書のテストが失敗したまま push した（CI で失敗） | `commit-gate.py` が文書を変えたコミットの前に文書のテストを流す・`tests/docs.test.js` の他のリポジトリの見分け | 済み |
| [023](HAR-023-port-fallback.md) | 道具のポートが決め打ちで、同時に動いていた JavaVisualizer のセッションと同じポートを使い、`test:dom` が止まった | `scripts/lib/serve-free.mjs`（ふさがっていたら次のポート）を 7 か所で使う・`tests/harness.test.js` | 済み |
| [024](HAR-024-test-dom-cache.md) | 画面の回帰テストが、毎回同じ比べる相手（HEAD）を撮り直していた（利用者の提案） | `scripts/lib/dom-cache.mjs`（リポジトリの外の `~/.cache/` に置く）・`capture-dom.mjs`・`tests/harness.test.js` | 済み |
| [025](HAR-025-wait-for-code.md) | 画面の取り込みが、`?code=` のサンプルを読み終える前に実行ボタンを押しうる（JavaVisualizer で偽の違いとして見つかった。台帳 XR-011） | `scripts/lib/page-ready.mjs`（選択欄が無効になるまで待つ）を 4 か所で使う・`tests/harness.test.js` | 済み |
| [026](HAR-026-protect-hook-false-positives.md) | 運用中のリポジトリを守る hook が、兄弟のタグの一覧と heredoc の中身を書き換えと読んで止めた（PyVisualizer で見つかった。台帳 XR-012） | `protect-production.py`（heredoc の中身を除く・改行で区切る・`git tag` の一覧を通す）・`tests/harness.test.js` | 済み |
| [027](HAR-027-handoff-show-at-start.md) | 引継ぎを書く側は hook が強制するが、読む側は CLAUDE.md の「まず引継ぎを読む」という文章頼みだった（JavaVisualizer の HAR-007 を写した。利用者の依頼） | SessionStart の hook `handoff-show.py`（「0. 最新」の節を見せる）・`tests/harness.test.js` | 済み |
| [028](HAR-028-ci-runs-on-docs.md) | 文書だけの push のたびに CI が走り、公開の実行と重なると取り消すおそれもあった（利用者の指摘） | `ci.yml` の `paths-ignore`（`docs/**`・`*.md`）・CLAUDE.md の進め方・`tests/harness.test.js` | 済み |
| [029](HAR-029-shared-repo-add-all.md) | 共有の agentic-coding-notes で `git add -A` をして、別のセッションが確認待ちで置いていた変更まで自分のコミットに入れて push した（台帳 XR-013） | `command-guard.py`（このリポジトリの外で、ファイルを名指ししない `git add`・`git commit -a` を止める）・`tests/harness.test.js` | 済み |
| [030](HAR-030-sibling-tests-skipped-in-mutation.md) | わざと壊す確認の一時的な作業ツリー（`/tmp`）から台帳が見えず、台帳を使う文書のテストが毎回飛ばされていた（GoVisualizer の HAR-001 で見つかった。台帳 XR-014） | `tests/docs.test.js`（台帳を git の本体の作業ツリーの隣で探す）・`mutation-check.mjs` に 1 通り | 済み |
| [031](HAR-031-stale-mutation-targets.md) | 評価器を書き換えて（ADR-016）、わざと壊す確認の 3 つの壊す場所が古くなったのが、全体を流すまで分からなかった | `tests/harness.test.js`（壊す場所がファイルにちょうど 1 か所ある）・`mutation-check.mjs` が表を export | 済み |
| [032](HAR-032-shared-repo-push-others-commits.md) | 共有の agentic-coding-notes で、出ていくコミットを確かめずに push し、ほかのセッションのコミットまで push した | `command-guard.py`（共有のリポジトリの push は単独のコマンドで。確かめるときに出ていくコミットを見せる）・`tests/harness.test.js`・`mutation-check.mjs` に 1 通り | 済み |
| [033](HAR-033-ui-deep-recursion.md) | 呼び出しの深さの上限を 3,000 段にして公開したら、画面の呼び出しツリーが深い再帰で JS のスタックを使い切った（エンジンのテスト・`test:dom` では見つからなかった。台帳 XR-021） | `tests/ui-deep-recursion.test.js`（上限の深さで画面を最後まで進め、全タブでエラーがない）・`mutation-check.mjs` に 1 通り | 済み |
| [034](HAR-034-pgrep-wait-and-parallel-mutation.md) | 確認の終わりを `while pgrep -f …` で待つ見張りが自分のシェルに当たって抜けない・`pgrep -f` の結果をそのまま kill に渡す・わざと壊す確認が長い（GoVisualizer の HAR-009・HAR-003。台帳 XR-022） | `command-guard.py`（待ちの条件の `pgrep -f`・kill に渡す形を止める。Monitor にも）・`mutation-check.mjs`（4 つ並べる・止めたら片付ける）・`tests/harness.test.js`・`mutation-check.mjs` に 3 通り | 済み |
| [035](HAR-035-quoted-redirect-misread.md) | 運用中のリポジトリを守る hook が、引用符の中の `>`（`=>`）・`;`・`|` をリダイレクト・区切りと読んで止める（GoVisualizer の HAR-010。台帳 XR-023） | `protect-production.py`（引用符の中を伏せてから区切り・リダイレクトを探す）・`tests/harness.test.js`・`mutation-check.mjs` に 2 通り | 済み |
| [036](HAR-036-mutation-changed-only.md) | わざと壊す確認（mutation）を、テスト・hook を変えるたびに全部の通り（約 5 分。JSInterpreter では 20 分超）流していたが、テストの穴はほぼすべて壊し方を足したときに見つかっていた（台帳 XR-034） | `mutation-check.mjs`（通りごとの印・変わった通りだけ・`--all`・`--status`）・`commit-gate.py`（関わる通りの印だけ）・`handoff-show.py`（全部を流してから 1 日たったら知らせる）・`tests/harness.test.js`・`mutation-check.mjs` に 6 通り | 済み |
| [037](HAR-037-mutation-leftover-dirs.md) | わざと壊す確認（mutation）を止めると、`node --test` の子のプロセスが動き続け、消した後の作業ツリーを作り直して `/tmp` に 4 つ残っていた（JSInterpreter の HAR-004 の呼びかけ。台帳 XR-035） | `mutation-check.mjs`（グループごと止める・起動のときに前の回の残りを片付ける）・`tests/harness.test.js`・`mutation-check.mjs` に 2 通り | 済み |
| [038](HAR-038-sibling-change-breaks-base-build.md) | 画面の作業ブランチで JS の言語プロファイルが新しいエンジンの名前を読むようになり、こちらのビルドの JS のエンジンの代わり（stub）に名前が足りず、ビルドと `test:dom` の比べる相手のビルドが落ちた | `build.mjs`（stub に名前を足す）・`capture-dom.mjs`（比べる相手をビルドできないときだけ、今のビルドの道具で） | 済み |
| [039](HAR-039-siblings-accepted-diffs.md) | 画面のタグの前の兄弟の画面の比べが、まったく同じときだけ印を書き、意図した違いを認める道がなかった。JS 版の比べる相手にも今のエンジンを入れていたので、エンジンを置き換えた違いが見えなかった（JSInterpreter の HAR-005 を写し戻した。台帳 XR-038） | `check-siblings.mjs`（6 つの言語・認めた違いの一覧・`--accept`・JS の相手のエンジン・前のタグにないサンプル）・`scripts/lib/siblings.mjs`・`harness-stamp.mjs`（印の対象の `also`）・`commit-gate.py` の文言・`tests/siblings.test.js`・`mutation-check.mjs` に 7 通り | 済み |
| [040](HAR-040-pinned-push.md) | 共有の agentic-coding-notes で、出ていくコミットの一覧を見せて push の許可を取ったあと、push までの間に別のセッションが足したコミット（`37c160b`）も出ていった（確かめるコマンドと push を同時に流していた） | `command-guard.py`（共有のリポジトリのブランチの push は、確かめたコミットを名指しした形 `push origin <コミット>:main` だけを通す。タグは通す）・`tests/harness.test.js`・`mutation-check.mjs` に 2 通り | 済み |
| [041](HAR-041-tag-listing-misjudged.md) | 画面の作業ブランチのタグの一覧を見るだけのコマンド（`git -C JSVisualizer-multilang tag --sort=-creatordate`・`--contains HEAD` など）を、hook（`commit-gate.py`）がタグを作る形と取り違えて止めた（GoVisualizer の HAR-023 で見つかった。台帳 XR-042） | `commit-gate.py`（`tag_creates`：タグの名前があり、一覧の形の選択肢がないときだけタグを作る形とみなす。選択肢の値は名前とみなさない）・`tests/harness.test.js`・`mutation-check.mjs` に 2 通り | 済み |
| [042](HAR-042-siblings-stale-worktrees.md) | 画面の比べ（`check-siblings.mjs`）が SIGKILL で止められると、兄弟のリポジトリに一時的な作業ツリーが登録されたまま残る（JavaVisualizer に 1 つ残っていた。HAR-037 の起動時の片付けがなかった） | `check-siblings.mjs`（名前にプロセスの番号を入れ、起動のときに各リポジトリと /tmp の残りを片付ける）・`scripts/lib/siblings.mjs` の `staleSiblingDirs`・`tests/siblings.test.js`・`mutation-check.mjs` に 2 通り | 済み |
| [043](HAR-043-deep-recursion-alone.md) | 3 つの確認を同時に流すと、深い再帰の画面のテストがメモリ不足で時間切れになった（3 回のうち 2 回。単独では通る） | `scripts/lib/alone-tests.mjs`（単独で流すテストの一覧）・`scripts/test.mjs`・`--defer-alone`（後回し。`npm run test:alone` を流すまでコミットの印が付かない） | 済み |
| [044](HAR-044-coverage-reported-unreached-line.md) | どのテストも届かない行を、カバレッジがふだん「通っている」と数えていて、ときどきだけ `coverage:check` が落ちた。その行にエンジンの誤りがあった（`thread t(fp, 5);` で落ちる） | 届く題材（`tests/cpp-cases/73_thread_function_pointer.cpp`）とわざと壊す確認 1 通り。`coverage:check` が「理由のない行」と言ったら、流し直して通っても、届くテストがあるかを確かめる |

## エージェントが使う道具

| 道具 | 使い方 |
|---|---|
| 全テスト | `npm test`（gcc・gdb との比較を含む。結果は `tests/.cache/`） |
| カバレッジの抜け | `npm run coverage:check` |
| 単独で流すテスト（深い再帰の画面） | `npm run test:alone`（`coverage:check`・`mutation:check` を `-- --defer-alone` で流したあとに。HAR-043） |
| 画面の回帰 | `npm run test:dom`（HEAD と作業中のソース） |
| 全サンプル × 全タブの撮影 | `node scripts/capture-spike.mjs <出力先>` |
| エンジンだけで実行 | `node scripts/run.mjs main.c [入力]` |
| 兄弟の画面の比較（画面を変えたとき） | `node scripts/check-siblings.mjs`（JS 版と、変更が使う機能を持つ言語だけ）・`--all`（6 つすべて。認めていない違いがなければ印を書く。タグの前）・`--accept <言語>=<理由>`（違いを読んで意図したものと確かめた後に、一覧に入れる。その回は印を書かない） |
| 印の確認 | `node scripts/harness-stamp.mjs check coverage｜test-dom｜siblings`・`node scripts/mutation-check.mjs --status [ファイル…]`（わざと壊す確認は通りごと） |
| 環境の点検 | `npm run doctor`（gcc・gdb・兄弟の worktree のタグ・CI と同じ作ったファイル・Chromium） |
| わざと壊す確認（mutation） | `npm run mutation:check`（前に通ってから変わった通りだけ）・`-- --all`（全部。約 5 分。高々 1 日 1 回、人の手で）・`-- 名前の一部`（見つけた通りを印に足す） |
| 1 つの場面の撮影 | `node scripts/shot.mjs <サンプル｜ファイル.c> --human 6 --tab memory -o 出力.png` |

