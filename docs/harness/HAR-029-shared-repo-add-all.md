# HAR-029: 共有のリポジトリで git add -A をして、別のセッションの未コミットの変更まで自分のコミットに入れた

- 日付: 2026-12-01
- 状態: 済み（台帳 XR-013）

## 起きたこと

2026-12-01 10:03、このリポジトリのセッションが、台帳の XR-006・007 を済みにするとき、`cd ../agentic-coding-notes` で `git add -A && git commit` を実行した。作業ツリーには、agentic-coding-notes で起動したセッションが、田中さんの「コミットしてよいか」の返事を待って置いていた未コミットの変更（07 章の整理など 9 ファイル・約 170 行）があり、それが台帳の題のコミットに入って push された（agentic-coding-notes `9053279`）。

中身は失われていないが、題と中身の対応（git log から 07 章の整理を探せない）と、田中さんがコミットを判断する機会が失われた。どの hook も止めなかった：`protect-production.py` が守るのは運用中の 3 つの main だけ、`commit-gate.py` は自分のリポジトリのコミットだけを見る。

## 変えた仕組み

- `.claude/hooks/command-guard.py`：このリポジトリの外（`cd` で移った先・`git -C` の先）で、ファイルを名指ししないでコミットに入れる操作を止める（deny）
  - `git add -A`・`--all`・`-u`・`--update`・`.`・`:/`・`*`、ディレクトリを指した `git add <ディレクトリ>`
  - `git commit -a`・`-am`・`--all`
  - 名指しした `git add cross-repo/XR-NNN-….md` は通す。このリポジトリの中は、これまでどおり（コミットの前は `commit-gate.py` が見る）
  - agentic-coding-notes だけでなく、作業ブランチの worktree（`../JSVisualizer-multilang`・`../JSInterpreter-core`）も対象にする。ほかの言語のセッションも同じ作業ツリーで作業するので、同じことが起こりうる
  - 止めたときの理由に「`git -C <リポジトリ> status --short` で自分が変えたファイルだけを確かめ、名指しして `git add` する」と書く
- CLAUDE.md「他のリポジトリの参照と更新」に 1 行（hook を指す）

## 確かめ方

- `tests/harness.test.js`：止める 10 例（`git -C ../agentic-coding-notes add -A`・`commit -am`・`add cross-repo`・作業ブランチの `commit -am` など）と、通す 7 例（名指しの `git add`・`commit --amend`・このリポジトリの中の `git add -A`・heredoc の中身）
- 直す前の hook では、足したテストが失敗する（確かめた）
- わざと壊す確認（mutation）に 1 通り：共有のリポジトリの `git add -A` を止めない

## 教訓

守る hook は「運用中のリポジトリ」を守っていたが、「ほかのセッションと共有している作業ツリー」は守っていなかった。共有の作業ツリーでは、`git status` に見える変更が自分のものとは限らない。JavaVisualizer・PyVisualizer の `command-guard.py` は、この hook とテストを写す（台帳 XR-013）。
