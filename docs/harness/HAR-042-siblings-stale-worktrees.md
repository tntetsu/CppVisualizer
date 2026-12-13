# HAR-042：画面の比べ（check-siblings）の一時的な作業ツリーが、兄弟のリポジトリに残る

- 日付：2026-12-13
- 状態：済み
- 元：agentic-coding-notes のセッションからの知らせ（田中さんの依頼）。HAR-037（わざと壊す確認の作業ツリーが /tmp に残った）と同じ形

## 起きた失敗

JavaVisualizer のリポジトリに、`scripts/check-siblings.mjs` が作った作業ツリー `/tmp/cppv-siblings-aCX34q`（detached）が登録されたまま残っていた（2026-12-13 に知らされた。調べたときには、もう消えていた）。

check-siblings は、比べる相手のタグと今の HEAD の作業ツリーを、画面の作業ブランチと各言語のリポジトリ（PyVisualizer・JavaVisualizer・GoVisualizer・このリポジトリ）に作る。抜けるときの片付け（`exit`・`SIGINT`・`SIGTERM`）はあったが、`SIGKILL` で止められる（裏の時間切れなど）と動かない。HAR-037 で mutation-check に足した「起動のときに前の回の残りを片付ける」仕組みが、check-siblings にはなかった。

## 変えた仕組み

- [`scripts/check-siblings.mjs`](../../scripts/check-siblings.mjs)：
  - 作業ツリーの名前に作ったプロセスの番号を入れる（`cppv-siblings-<pid>-…`）
  - 起動のときに、画面の作業ブランチと各言語のリポジトリの `git worktree list`、`/tmp` の `cppv-siblings-*` を見て、前の回の残りを片付け、各リポジトリで `git worktree prune` する
  - `SIGHUP` でも片付ける（mutation-check と同じ）
- [`scripts/lib/siblings.mjs`](../../scripts/lib/siblings.mjs) の `staleSiblingDirs`：片付けるものの選び方。番号のプロセスがもういないもの。番号のない古い名前（この直しの前の版が作ったもの）は、ほかのセッションが前の版を流している最中かもしれないので、3 時間より古いものだけ（mutation-check は番号のない名前をすぐ片付けるが、check-siblings はほかのリポジトリのセッションも流すので、慎重にした）

## 確かめ方

- `tests/siblings.test.js`：選び方（生きているプロセスのものは残す・番号のない新しいものは残す・ほかの道具の作業ツリーとリポジトリ本体は触らない・同じものが 2 回出ても 1 回）と、道具が名前に番号を入れ、兄弟のリポジトリも見ること。直す前の道具で失敗することを確かめた
- わざと壊す確認に 2 通り（生きているプロセスの作業ツリーも片付ける・起動のときに片付けない）
- 実際に流した：番号のプロセスがいない作業ツリーと、5 時間前の番号のない古い名前のディレクトリを置いて `--all` を流し、両方が片付き、流した後に残りがないこと（下の「結果」）

## 結果

2026-12-13 に、このリポジトリに番号のプロセスがいない作業ツリー `/tmp/cppv-siblings-999999-fake`、`/tmp` に 5 時間前の番号のない古い名前のディレクトリと、作ったばかりの番号のない名前のディレクトリを置いて、`node scripts/check-siblings.mjs --base multilang-2026.12.11 --all` を流した：

- 起動のときに「前の回が残した作業ツリーを 2 個片付けた」（番号のプロセスがいないものと 5 時間前のもの）。git の登録も消えた。作ったばかりのものは残した（決めたとおり。流した後に手で消した）
- 6 言語とも認めていない違い 0、印を書いた
- 流した後、`/tmp/cppv-siblings-*` はなく、画面の作業ブランチ・PyVisualizer・JavaVisualizer・GoVisualizer・このリポジトリの `git worktree list` にも残りはなかった
