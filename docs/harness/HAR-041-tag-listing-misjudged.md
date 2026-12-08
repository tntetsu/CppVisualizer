# HAR-041：タグの一覧を見るだけのコマンドを、タグを作る形と取り違えて止めた（台帳 XR-042）

- 日付：2026-12-08
- 見つけた所：GoVisualizer の HAR-023（コミット `7c1d26d`）。GoVisualizer の判定はこのリポジトリ（ハーネスの正）の写しなので、正にも同じ誤りがあった
- 状態：済み

## 起きた失敗

GoVisualizer のセッションが、画面の作業ブランチのタグの一覧を見るだけのコマンド `git -C JSVisualizer-multilang tag --sort=-creatordate | head -3` を流したところ、hook（`.claude/hooks/commit-gate.py`）が「タグを付ける前に `check-siblings --all` を流してください」と止めた（HAR-039 の印）。

hook は、`-l`・`--list`・`-d`・`--delete`・`-v`・`--verify` があるとき（と引数がないとき）だけを一覧の形とみなし、それ以外はすべてタグを作る形としていた。`--sort`・`--contains`・`--no-contains`・`--points-at`・`--merged`・`--no-merged`・`--format`・`--column`・`-n<数>` の一覧の形を見ていなかった。このリポジトリでも、`git -C ../JSVisualizer-multilang tag --sort=-creatordate` と `tag --contains HEAD` が止まることを確かめた。

止めすぎの誤りで、止めるべきもの（タグを作る形）を通す誤りではない。`-l` を付ければ通るので作業は止まらないが、止められたセッションが要らない `check-siblings --all`（約 10 分）を流すおそれがあった。

## 変えた仕組み

- `.claude/hooks/commit-gate.py`：`tag_creates(args)`。タグの名前（選択肢でない引数）があり、一覧の形の選択肢がないときだけ、タグを作る形とみなす。値を次の引数に取る選択肢（`-m`・`--message`・`-F`・`--file`・`-u`・`--local-user`・`--cleanup`・`--contains` など）の値は、タグの名前とみなさない（GoVisualizer の `7c1d26d` をそのまま写した）

## 確かめ方

- `tests/harness.test.js`：止めた形そのもの・`--contains HEAD`・`--points-at HEAD`・`-n5`・引数なしは通し、`-m "x y" <名前>`・`-a -m x <名前> HEAD`・`-f <名前>` は止める。直す前の hook でこのテストが失敗することを確かめた
- わざと壊す確認（mutation）に 2 通り（一覧の形の選択肢を見ない・選択肢の値を名前とみなす）

## 写す先

台帳 XR-042：JSInterpreter（feature/js-lezer）・JavaVisualizer・PyVisualizer の `commit-gate.py` も同じ判定を持つ。それぞれのセッションで写す
