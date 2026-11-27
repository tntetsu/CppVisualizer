# HAR-005: `pkill -f` が自分のシェルにも当たった

- 日付: 2026-11-27
- 状態: 済み

## 起きたこと

裏で流していた比較を `pkill -f "capture-js-dom.mjs …"` で止めようとしたら、その文字列を含む、コマンドを動かしているシェル自身も止まり、続きの手順が実行されなかった。

## 変えた仕組み

PreToolUse の hook [`.claude/hooks/command-guard.py`](../../.claude/hooks/command-guard.py)：`pkill -f`・`killall` を止め、「`pgrep -fa` で番号を確かめて `kill <番号>` で止める」と返す。

## 確かめ方

`tests/harness.test.js`（止める・`pgrep`・`kill <番号>` は通す）。

## 追記：コミットのメッセージの中の語で止まった

最初の版はコマンドの文面を正規表現で探していたため、この hook を直すコマンド（Python の heredoc の中に `pkill -f` の文字列があった）そのものを止めた。コマンドを `&&`・`;`・`|`・改行で区切り、各コマンドの先頭の語で判定するように直し、メッセージ・heredoc の中の語では止まらないことをテストに足した。
