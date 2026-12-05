# HAR-035：運用中のリポジトリを守る hook が、引用符の中の > ・ ; ・ | をリダイレクト・区切りと読む（台帳 XR-023）

- 日付：2026-12-05
- 状態：済み（このリポジトリ）。JavaVisualizer・PyVisualizer の写しは台帳 XR-023
- 元：GoVisualizer の HAR-010。ハーネスの正はこのリポジトリなので、正に戻した

## 起きた失敗（GoVisualizer、2026-12-03）

GoVisualizer のループの回で、`node -e "…filter(c=>/^(maybe|run|runN):/.test(c))…"` を、`protect-production.py` が「このリポジトリの外（`/^(maybe`）への書き込み」と読んで止めた。`bash_target` が、引用符の中でも `&&`・`||`・`;`・`|`・改行で区切り、引用符の中の `>`（アロー関数の `=>`）をリダイレクトと読んでいた。このリポジトリの hook も同じ書き方だった（起きてはいない）。

## 変えた仕組み

- `.claude/hooks/protect-production.py`：
  - `mask_quotes(s)`：引用符の中の文字を `_` にした、同じ長さの文字列（`'…'` の中は `\` も文字。`"…"` と外では `\` で次の文字を逃がす）
  - `split_segments(command)`：伏せた文字列で区切りの位置を探し、元の文字列を切る
  - `bash_target`：リダイレクトは伏せた文字列で探し、書き込み先は元の文字列から取って引用符を外す（`> "../x/a b.txt"` も止める）。`shlex.split` に渡す前に、見つけたリダイレクトの範囲を消す
- `tests/harness.test.js`：引用符の中の `>`・`;`・`|` を通す 5 例（GoVisualizer のループで止まったものを含む）と、引用符で囲んだ書き込み先を止める 2 例
- わざと壊す確認（mutation）に 2 通り（引用符の中を伏せない・区切りを元の文字列で探す）。heredoc の壊し方の壊す場所を `split_segments(strip_heredocs(command))` に直した

ほかの hook（`command-guard.py`・`commit-gate.py`）の区切り方は変えていない（GoVisualizer と同じ。引用符の中で区切ると、多くは止めすぎる・確かめすぎる側に倒れる。困る例が出たら同じ `split_segments` に替える）。

## 確かめ方

- 足した通す例は、直す前の hook で失敗し、直した後で通ることを確かめた
- `npm run mutation:check -- 引用符`
