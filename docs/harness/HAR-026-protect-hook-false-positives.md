# HAR-026: 運用中のリポジトリを守る hook が、タグの一覧と heredoc の中身を書き換えと読んで止める

- 日付: 2026-12-01
- 状態: 済み（台帳 XR-012）

## 起きたこと

PyVisualizer のセッションが、このリポジトリから写した `.claude/hooks/protect-production.py`（HAR-007）に、書き換えでない操作を止められた（PyVisualizer の HAR-005）。hook の正はこのリポジトリなので、台帳 XR-012 で、ここで直すように回ってきた。

1. `git -C ../JSInterpreter tag -l "multilang-*"`（兄弟のタグを調べる）：`git tag` を書き換えのサブコマンドとして扱い、一覧（`-l`）を区別していなかった。`git branch`・`git worktree list` の一覧は通していたが、`git tag` は抜けていた
2. heredoc の中の文字列（`python3 - <<'EOF'` でテストのファイルに書き足す `tee ../BhvVisualizer/x.txt` など）：中身をコマンドとして読んでいた。`commit-gate.py` は HAR-010 の追記で heredoc の中身を除いていたが、この hook には入れていなかった。改行で区切った 2 つ目のコマンドも、区切りとして扱っていなかった

## 変えた仕組み

- `protect-production.py`：PyVisualizer の直しを写した
  - `strip_heredocs`（`commit-gate.py` と同じ）で heredoc の中身を除いてから調べる。heredoc で書く先（`cat > ../JSVisualizer/x <<EOF`）は最初の行に残るので、これまでどおり止める
  - 改行でもコマンドを区切る
  - `git tag` は、一覧（引数なし・`-l`・`--list`・`-n`・`--contains`・`--points-at`）と中身を見る（`-v`）だけなら通す。作る・消す（`git tag x`・`-d`・`-a`）は止める
- `tests/harness.test.js`：PyVisualizer の HAR-005 の例（止める 5 つ・通す 5 つ）を写した

## 確かめ方

- 直す前の hook では、足したテストが失敗する（確かめた）
- わざと壊す確認（mutation）に 2 通り：heredoc の中身をコマンドと読む、兄弟のタグの一覧を止める

## 教訓

同じ考え方の処理（heredoc の中身を除く）を 2 つの hook に書くと、片方だけに入れて終わる。写した先で見つかったものは、元で直して、写した先と同じテストを置く（HAR-025 と同じ）。
