# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-05。台帳の課題 XR-030・XR-022・XR-023）

### 今の状態

- **台帳 XR-023（利用者の依頼、2026-12-05）＝ HAR-035 は済み・コミット済み・未 push**（GoVisualizer の HAR-010 を正に戻した）：`protect-production.py` が引用符の中の `>`・`;`・`|` をリダイレクト・区切りと読まない（`mask_quotes`・`split_segments`）。`tests/harness.test.js` に通す 5 例・止める 2 例（通す例は直す前の hook で失敗を確かめた）。わざと壊す確認に 2 通り・heredoc の壊す場所を直した。台帳 XR-023 に CppVisualizer の側を書いた（agentic-coding-notes に名指しでコミット、未 push。Java・Python が残るので「まだ」）。ゲート：全テスト 1,071 件・わざと壊す確認 93 通りすべて検出（画面・エンジンは変えていない）。**確認待ち**：2 つのリポジトリの push
- **台帳 XR-022（利用者の依頼、2026-12-05）＝ HAR-034 は済み・push 済み**（`ff4d2db`、CI 47455941274 成功。agentic-coding-notes の `7236de2` も push 済み）（GoVisualizer の HAR-009・HAR-003 を正に戻した）：`command-guard.py` が while・until の条件の `pgrep -f`（`[ ]` 入りは通す）と、`pgrep -f` の結果をそのまま kill に渡す形を止める。Monitor にも効く（matcher `Bash|Monitor`）。`mutation-check.mjs` は作業ツリー 4 つで並べ（`CPPV_MUTATION_JOBS`）、止めたら片付ける。壊し方 3 通りを足し 91 通りすべて検出（並べないと 463 秒 → 167〜200 秒）。途中で止めても作業ツリーは残らない。3 つの確認の同時：順に 417 秒 → 同時に 267 秒（2 回とも通った。空きメモリの最小 1.4〜1.7 GB）を CLAUDE.md の「ルーチン」に書いた。台帳 XR-022 に CppVisualizer の側を書いた（agentic-coding-notes に名指しでコミット、未 push。Java・Python の写しが残るので「まだ」）。画面・エンジンは変えていないので `test:dom` の違いは見ていない（測る中で流して違いなし）

- **台帳 XR-030（利用者の依頼、2026-12-05）の CppVisualizer の側は済み・push・公開済み**（`657e585`。CI 47447479289・公開の手動の実行 47447834013 とも成功。agentic-coding-notes の `5d205ac` も push 済み）：駆動役を共通コアの `drive` に置き換えて `trampoline.js` を消し、`write-tracking.js` は C の足し分（`CachingSeen`・書き込みの通し番号・`recorded`）だけをコアの `TrackingRecorder`・`TrackedMap` の派生クラスとして残した（GoVisualizer の write-tracking-core-plan.md の 7 節）。呼び出しの深さの上限を 3,000 段に（`sum(2998)` が動く。ADR-016 例 4、前の上限で失敗を確かめた）。CI の参照を `multilang-core-2026.12.04`・`multilang-2026.12.05` に、CLAUDE.md の「最新」も上げた。ADR-016・017・HAR-033 に追記、マニュアル 4 つの「1,000」を「3,000」に。`scripts/lib/site-dom-compare.mjs` に GoVisualizer のサイトの名前の引数を写し戻した
  - 確かめたこと：移す前と後の 111 本のトレースが同一性の形まで同じ（`compare-traces.mjs`）。画面を `multilang-2026.12.01.4` → `2026.12.05` に上げても C 版・C++ 版の 59 本・4,189 件が同じ（HEAD＋古い画面 と 作業中＋新しい画面を `site-dom-compare.mjs` で比べた）。全テスト 1070 件・`coverage:check`・`test:dom`（違いなし）・わざと壊す確認（mutation、88 通りすべて検出。駆動役の 1 通りは共通コアのテストへ移したので外し、上限の 1 通りは「上限をなくす」に替えた）・`ui-deep-recursion` が 3,000 段で通る
  - 台帳 XR-030 に CppVisualizer の側の済みを書いた（agentic-coding-notes に名指しでコミット、未 push。Python・Java が残るので「まだ」のまま）
  - 公開したサイトで確かめた：止まらない再帰は C 版（日本語）・C++ 版（英語）とも 0.5 秒で 3,000 段の上限の説明を出し、最後まで進めて全タブを開いてもブラウザのエラー 0 件。**ただし `sum(2998)` は、深さより先に画面の最大ステップ数 50,000（画面の作業ブランチの `debugger-adapter.js`。全言語共通）に当たって止まる**（エラー 0 件。この形の再帰で画面が最後まで動くのは約 1,920 段まで）。ADR-016 の追記の例をこれに合わせて直した（未コミット。HAR-028 のとおり次の作業と一緒に出す）
  - **利用者の判断（2026-12-05）：画面の最大ステップ数は 50,000 のまま**（ADR-016 の追記に記録。未コミット）
- Phase 10（型変換の演算子）・HAR-024（画面の回帰テストのキャッシュ）・HAR-025（台帳 XR-011：`?code=` のサンプルを読み終えるまで待つ）は push・公開済み
- 台帳 XR-010（ポートのぶつかり）：3 つのリポジトリとも済み。このセッションで、画面の回帰テストを 2 つ同時に流して両方通ることを確かめ、台帳に書いた（push 済み）
- **台帳 XR-012（利用者の依頼）＝ HAR-026 は済み・push 済み**：運用中のリポジトリを守る hook が、兄弟のタグの一覧（`git -C ../JSInterpreter tag -l`）と heredoc の中身を止めていた。PyVisualizer の直しを写した。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、73 通り）は通した（画面は変えていないので `test:dom` は要らない）。台帳の XR-012 は、JavaVisualizer の側がまだなので「まだ」のまま（agentic-coding-notes も push 済み）
- JavaVisualizer・PyVisualizer のセッションが同時に作業中のことがある。向こうのリポジトリは書き換えない。agentic-coding-notes は共有なので、push の前に `git pull`
- **HAR-027（利用者の依頼）は済み・push 済み**（CI 成功）：セッションの始まりに、この「0. 最新」の節を見せる SessionStart の hook `handoff-show.py`（JavaVisualizer の HAR-007 を写した）。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、74 通り）は通した

- **台帳 XR-007・XR-006（利用者の依頼）は済み・push・公開済み**（このリポジトリ・画面の作業ブランチ `../JSVisualizer-multilang`（`d407297`・`e03a5c2`）・タグ `multilang-2026.12.01`・agentic-coding-notes。公開したサイトで、`19_linked_list` の HEAP が `#0 value:1` から順に並ぶこと、`11_sort_structs` の配列のマスが 194px なこと、エラー 0 件を確かめた）
  - XR-007：配列タブの構造体のマスを、描く文字の幅に（450px → 190px ほど）。XR-006：HEAP の箱の番号を確保した順に（C の言語プロファイルの `heapOrder`）
  - ゲート：`check-siblings --all`（JS・Python・Java は変わらない）、全テスト・`coverage:check`・`test:dom`（12 本で HEAP の箱の番号だけが変わった。意図した違い）・わざと壊す確認（74 通り）。マニュアルのメモリの画像 4 枚を撮り直した
  - CI の `VISUALIZER_REF` と CLAUDE.md の「最新」を `multilang-2026.12.01` に上げた（タグも push 済み。CI は成功）
- **式評価のビューの表が切れる件（利用者の依頼）は済み**：原因は画面の CSS（`.xev-section` が flex で縮み、下の行が切れる。全言語）。画面の作業ブランチで直した（`ed69f43`、ADR-058、タグ `multilang-2026.12.01.2`）。このリポジトリに `tests/ui-exprtrace.test.js`、CI の参照と CLAUDE.md の「最新」を上げ、マニュアルの式評価の画像 4 枚を撮り直した。ゲート（`check-siblings --all`・全テスト・`coverage:check`・わざと壊す確認）は通した。push・公開済み（公開したサイトで、表が 4 つの場面でも切れず、入れ物がスクロールすることを測って確かめた）。JS 版の main の同じ不具合は学期後のマージ（XR-001）まで残る

- **台帳 XR-008（利用者の依頼）は済み**：メモリのビューで、派生クラスの箱を、クラスの名前を添えた点線の枠で分ける（画面の作業ブランチ `036ca7a`・ADR-056 の追記・タグ `multilang-2026.12.01.3`、このリポジトリの `fieldGroups`・ADR-011 の追記・C++ のマニュアル）。ゲート：`check-siblings --all`・全テスト・`coverage:check`・`test:dom`（`cpp:41_inheritance` の 3 場面で枠が出る：意図した違い）・わざと壊す確認（74 通り）。push・公開済み（公開したサイトの `41_inheritance` で、`Cat c` とヒープの `new Cat` が `Animal`・`Cat` の枠に分かれ、`Animal a` は枠なし、エラー 0 件）

- **HAR-028（利用者の依頼）は済み・push 済み**（CI 成功。文書だけの push で CI が走らないことも確かめた）：文書だけ（`docs/`・直下の `*.md`）の push では CI を走らせない（`ci.yml` の `paths-ignore`）。公開の結果を書くだけのコミットは、すぐに push せず次の作業と一緒に出す（CLAUDE.md）

- **HAR-028 の追記（push 済み。CI 成功）**：XR-003 の公開のとき、push の実行が公開の手動の実行を取り消した（push のイベントが 2 秒遅れて届いた）。`ci.yml` の取り消しのまとまりをイベントの種類で分けた。公開はやり直して成功した
- **台帳 XR-003（利用者の依頼）は済み・push・公開**：文字列リテラルを、右の欄の HEAP の下の Static の小見出しの下に描く（画面 `ea5fabb`・ADR-056 の追記・タグ `multilang-2026.12.01.4`、このリポジトリの `heapSection`・ADR-005 の追記・マニュアル 4 つ）。ゲート：`check-siblings --all`・全テスト・`coverage:check`・`test:dom`（C 版の 2 本で Static の区分が出る：意図した違い）・わざと壊す確認（75 通り）

- **台帳 XR-013（利用者の依頼）＝ HAR-029 は済み・push 済み（CI 成功）**：共有の agentic-coding-notes で `git add -A` をして、別のセッションの確認待ちの変更まで自分のコミットに入れた件。`command-guard.py` が、このリポジトリの外（agentic-coding-notes・作業ブランチの worktree）での `git add -A`・`.`・`-u`・ディレクトリ・`git commit -a` を止める（名指しの `git add` は通す）。CLAUDE.md に 1 行。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、77 通り）（画面は変えていないので `test:dom` は要らない）。台帳は JavaVisualizer・PyVisualizer の写しが残るので「まだ」のまま（台帳に CppVisualizer の側の済みを書いた）

- **GoVisualizer の段階 S（利用者の依頼。`../GoVisualizer/docs/start-plan.md`）は済み**：`../GoVisualizer` を作り、Go 1.27.4・Delve 1.27.2 を `~/.local/go`・`~/go/bin` に入れて `~/.local/bin` にリンクし、このリポジトリのハーネス（hooks 6 つ・印・わざと壊す確認・文書のテスト・`doctor`・CI）を写した（向こうの `docs/development-plan.md` 5 節）。GitHub に private で作って push し（利用者の許可）、CI は成功。初回のわざと壊す確認の見逃しから、向こうの HAR-001 と台帳 XR-014。agentic-coding-notes は地図・XR-014 を push 済み
- 上の文書だけのコミット（`8fe65f5` など）も、XR-014 のコミットと一緒に push 済み。この引継ぎの push の結果の書き足しは未コミット（Cpp-HAR-028 のとおり次の作業と一緒に出す）
- **台帳 XR-014（利用者の依頼）＝ HAR-030 は済み**：`tests/docs.test.js` が台帳を git の本体の作業ツリーの隣で探す（わざと壊す確認の一時的な作業ツリーで、台帳を使うテストが飛ばされていた）。壊し方「台帳にない番号を引継ぎに書く」を足し、直す前に見逃すことを確かめた。ゲート：全テスト（1052 件）・`coverage:check`・わざと壊す確認（78 通り）（画面は変えていないので `test:dom` は要らない）。GoVisualizer も印を Cpp-HAR-030 に上げ、同じ壊し方を足した（26 通り）。台帳は Java・Py の側が残るので「まだ」のまま。push 済み（CppVisualizer・GoVisualizer とも CI 成功。agentic-coding-notes は別のセッションで push 済み）
- **台帳 XR-016（利用者の依頼）の CppVisualizer の側は済み・未 push**：共通コアの写しの共有（JSInterpreter の ADR-018、タグ `multilang-core-2026.12.01`、push 済み）に合わせ、CI の `INTERP_CORE_REF` と CLAUDE.md の「最新」を上げた（push 済み・CI 成功。agentic-coding-notes も push 済み）。確かめたこと：作業中のソースで一時的に `Recorder.shareSnapshots = false` にして `test:dom` を流し、共有あり（HEAD）・なしで C 版・C++ 版の 59 本・4,189 場面の表示がすべて同じ（台帳の見込みどおり、C/C++ では「変わった」の強調の変化は 0。一時的な行は戻した）。深さ 100 の再帰でトレースのメモリが 21.9 MB → 1.5 MB。全テスト（1052 件）は通した（src は変えていないので `coverage:check`・`test:dom` の印は要らない）。台帳には CppVisualizer の側の済みを書いた（Python・Java の側が残るので「まだ」のまま）
- **再帰の深さ（利用者の依頼）**：案 1（止まらない再帰と決めつけない説明。ADR-004 の追記）はコミット `3553e79`（push）。**続けて台帳 XR-018（利用者「GoVisualizer と同じ方法で」）＝ ADR-016 は済み・コミットして push（利用者の依頼）**：評価器をジェネレーター＋トランポリンにした（`trampoline.js`（2026-12-05 に共通コアへ移して消した）・`interpreter.js` の 49 関数を `function*`、`CRecorder` は `enter`・`exit`・`muted`、`std::sort` の比べ方の関数は入れ子の駆動役）。呼び出しの深さの上限 2000 → 1000（記録の時間が深さの 2 乗。台帳 XR-019）。`sum(500)` が動く（ブラウザでも確かめた）。足したもの：`scripts/compare-traces.mjs`（前後のトレースの比較。111 本すべて同一性の形まで同じ）・`tests/trampoline.test.js`（`yield` の付け忘れをソースで見つける）・ADR-016 例 1〜3（直す前に失敗を確かめた）・わざと壊す確認 3 通り。マニュアル 4 つの「2,000 段」を直し、反映済みの印を ADR-016 に。ゲート：全テスト・`coverage:check`・`test:dom`（違いなし）は通した。わざと壊す確認（mutation、全体）で、書き換えで古くなった壊す場所 3 つを見つけて直し、**HAR-031**（壊す場所がソースにあるかを `tests/harness.test.js` が数秒で確かめる。`mutation-check.mjs` は表を export）。全体を流し直して 81 通りすべてを見つけた。全テストは 1061 件。HAR-031 を Java・Py・Go の写しに要るかは未検討。気づいたこと：長い連結リスト（5,000 個）の記録がとても遅い（前から。XR-019）。台帳は XR-018 に CppVisualizer の側の済みを書いてコミット（`d8c97b1`、push）。agentic-coding-notes には PyVisualizer のセッションの未コミットの変更（README・XR-018・XR-019）があるので、名指しで自分の分だけコミットした
- **HAR-032（2026-12-02）**：ADR-016 を push したあと、agentic-coding-notes を `git log … && git push` の 1 つのコマンドで push し、GoVisualizer のセッションのまだ push していなかったコミット `ee30508`（XR-019 の書き足し）まで push した（自分の `d8c97b1` は別のセッションが push 済みだった）。利用者に伝えた。`command-guard.py` が共有のリポジトリの push をほかのコマンドとつなぐと止め、push だけなら出ていくコミットを見せて確かめる。テスト・わざと壊す確認 1 通り（全体 82 通りすべてを見つけた）・CLAUDE.md に 1 文。コミット `b7d15b4`・push 済み（CI 成功）
- **ADR-016・HAR-032 は公開済み**（2026-12-02、利用者の依頼。手動の実行 46777540400 成功）。公開したサイトで確かめた：C 版 `sum(500)` が 3.1 秒で最後まで動き正しい出力・`sum(1000)` は 6.5 秒で上限の説明（日本語）・C++ 版（英語表示）`sum(500)` も動く。ブラウザのエラーは 0 件。この書き足しは未コミット（HAR-028 のとおり次の作業と一緒に出す）
- **台帳 XR-019（利用者の依頼）＝ ADR-017 は済み**：記録の写しを、書き込みを数えて使い回す（GoVisualizer の `write-tracking.js` を写し、C で 3 つ足した：`static` のスコープ・書き込みのない物の写しの使い回し `CachingSeen`・写していない箱への書き込み）。sum(998) 3.7 秒 → 0.1〜0.3 秒、止まらない再帰 0.3 秒・11 MB、連結リスト 1,000 個 110 秒 → 11.5 秒。`tests/write-tracking.test.js`（追跡あり・なしの比較 111 本＋22 の形）・ADR-017 例 1（直す前に失敗を確かめた）・わざと壊す確認 6 通り。途中で直したこと：ラムダ式のノードへの書き足しの知らせ忘れ・`TrackedMap` のフィールドで JSON が循環。`test:dom` は違いなし。マニュアル 4 つの「1,000 段で数秒」を消し、反映済みの印を ADR-017 に。台帳 XR-019 に CppVisualizer の側を書いてコミット（`77d8f24`）。**この push は PyVisualizer のセッションが行う**（利用者。こちらからは agentic-coding-notes を push しない）。呼び出しの深さの上限を 3,000 段に上げて公開（`21df436`、手動の実行 46801387746）したところ、止まらない再帰のあと画面の呼び出しツリー（JSVisualizer の `trace-builder.js` の `#computeCost`）が JS のスタックを使い切った。**利用者の判断で 1,000 段に戻して公開し直した**（`64a7a14`、push・公開済み、CI・手動の実行 46807812646 とも成功。ゲート：全テスト 1069 件・coverage:check・test:dom 違いなし・わざと壊す確認 89 通り）。公開したサイトで確かめた：止まらない再帰が C 版・C++ 版とも 0.4 秒で上限の説明を出し、最後まで進めて全タブを開いてもブラウザのエラー 0 件。`sum(998)` は 0.3 秒で正しい出力。この書き足しは未コミット（HAR-028）。**利用者の判断（2026-12-02）：上限は 1,000 段のまま。XR-021（画面の再帰）は、別途、共通モジュール化のときにその作りで直す**（台帳 XR-021 に記録：コミット `fa0f27b`、push は PyVisualizer のセッション）。HAR-033（`tests/ui-deep-recursion.test.js`：上限の深さで画面を最後まで進め全タブでエラーなし）、台帳 XR-021（画面を直したら 3,000 段に上げる。GoVisualizer にも同じ不具合がありそう。agentic-coding-notes にコミット済み・push は PyVisualizer のセッション）。ゲート：全テスト 1068 件・`coverage:check`・`test:dom`（違いなし）・わざと壊す確認 88 通り。コミット・push・公開（利用者の依頼）

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）で、push していないものを確かめる。push・公開は利用者に確認を取ってから
2. 残った課題（phase10-report 4 節）は保留（利用者の判断）。次に何をするかは利用者に聞く
3. 台帳の「まだ」の項目（XR-001：学期後のマージ・XR-009：ハーネスの共有の置き場、学期後・XR-013：Java・Python の側の写し・XR-014：Java・Python の側の写し・XR-019：Java の側と共通コアへ移すこと）。GoVisualizer の続き（Phase 0）は GoVisualizer で起動したセッションで。XR-003・006・007・008・010・011・012 は済み

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
