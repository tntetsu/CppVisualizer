# HAR-037：わざと壊す確認（mutation）の一時的な作業ツリーが /tmp に残る（台帳 XR-035）

- 日付：2026-12-07
- 状態：済み（このリポジトリ。ハーネスの正）。GoVisualizer・PyVisualizer・JavaVisualizer・JSInterpreter（feature/js-lezer）の写しは台帳 XR-035
- 元：JSInterpreter（feature/js-lezer）の HAR-004 の呼びかけ（台帳 XR-034。SIGKILL で止められると、一時的な作業ツリーが 18 個残っていた）

## 起きた失敗

呼びかけを受けて調べると、このリポジトリでも `/tmp/cppv-mutation-*` が 4 つ残っていた（2026-12-05）。git の作業ツリーとしての登録は消えていて、中身は `tests/.cache/` の gcc の結果だけだった。

止めたとき（HAR-034 で足したシグナルの片付け、または 10 分の時間切れ）に、`node --test` の親のプロセスだけを `SIGKILL` で止めていた。子のテストのプロセスは動き続け、消した後の作業ツリーに本物の結果（`tests/.cache/`）を書いて、ディレクトリを作り直していた。時間切れのときは、子が動き続けて CPU も使い続ける。

また、わざと壊す確認そのものが `SIGKILL` で止められると（裏の時間切れなど）、`exit` の片付けが動かず、作業ツリーが登録されたまま残る（JSInterpreter で起きたもの。このリポジトリでは起きていない）。

## 変えた仕組み

- `scripts/mutation-check.mjs`：
  - テストを自分のプロセスグループで動かし（`spawnGroup`。`detached`）、止めるときはグループごと止める（`killGroup`。`process.kill(-pid)`）。時間切れ・シグナルの片付けの両方
  - 作業ツリーの名前に作ったプロセスの番号を入れ（`cppv-mutation-<pid>-…`）、起動のときに、番号のプロセスがもういない（または番号のない古い名前の）作業ツリー・ディレクトリを片付ける（`staleMutationDirs`。git の作業ツリーの一覧と `/tmp` の両方を見る。そのあと `git worktree prune`）
- `tests/harness.test.js`：片付ける・残すものの選び方と、孫のプロセスまで止まること
- わざと壊す確認に 2 通り（前の回の残りを片付けない・親だけを止める）

JSInterpreter の呼びかけのもう 1 つ（本物を子プロセスで動かすときに、カバレッジの設定 `NODE_V8_COVERAGE` が渡って結果が変わらないか）は、このリポジトリには当たらない。本物は gcc・gdb で、Node ではない。CI の Node をメジャー版（`'22'`）だけで書いているが、エンジンの出力は V8 の文面に頼らない。

## 確かめ方

- `node --test tests/harness.test.js`
- `npm run mutation:check`：残っていた 4 つが片付き、流した後に新しい残りがないこと（`ls -d /tmp/cppv-mutation-*`・`git worktree list`）
