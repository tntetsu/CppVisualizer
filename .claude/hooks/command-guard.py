#!/usr/bin/env python3
"""危ないコマンドを止める・人に確かめる PreToolUse フック（Bash 用。docs/harness-plan.md 3-1・3-7、HAR-005）。

- 止める（deny）:
    pkill -f・killall … コマンドの文面で探すと、そのコマンドを動かしている自分のシェルにも当たる
                        （2026-11-27、pkill -f capture-js-dom が、その文字列を含むシェルを止めた。HAR-005）。
                        pgrep -fa で番号を確かめ、kill <番号> で止める
- 人に確かめる（ask）:
    git push・タグの push・gh の公開につながる操作（workflow run・release・repo create/edit）
        … CLAUDE.md「確認を取ること」。利用者が許可すれば通る
    rm -rf で、このリポジトリとセッションの一時ディレクトリ（/tmp/claude-*）の外を消す

入力（標準入力の JSON）: { tool_name: "Bash", tool_input: { command }, cwd }
"""
import json
import os
import re
import shlex
import sys


def decide(decision, reason):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": decision,
        "permissionDecisionReason": reason}}, ensure_ascii=False))


def repo_root():
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.realpath(os.path.join(here, "..", ".."))


def outside_paths_of_rm(command, cwd):
    """rm -r（-rf・-fr）の対象のうち、このリポジトリとセッションの一時ディレクトリの外にあるもの"""
    out = []
    for seg in re.split(r"&&|\|\||;|\|", command):
        try:
            words = shlex.split(seg)
        except ValueError:
            continue
        if not words or words[0] != "rm":
            continue
        flags = "".join(w[1:] for w in words[1:] if w.startswith("-") and not w.startswith("--"))
        if "r" not in flags.lower() and "--recursive" not in words:
            continue
        for w in words[1:]:
            if w.startswith("-"):
                continue
            p = os.path.realpath(os.path.join(cwd, os.path.expanduser(w)))
            ok = p.startswith(repo_root() + os.sep) or re.match(r"^/tmp/claude-[^/]+/", p + "/")
            if not ok or p == repo_root():
                out.append(w)
    return out


def commands_of(command):
    """&& ・ || ・ ; ・ | で区切った各コマンドの語の列（先頭の環境変数の代入を除く。区切れないものは除く）。
    コミットのメッセージや heredoc の中の語は、コマンドとして数えない"""
    out = []
    for seg in re.split(r"&&|\|\||;|\||\n", command):
        try:
            words = shlex.split(seg)
        except ValueError:
            continue
        while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
            words = words[1:]
        if words:
            out.append([os.path.basename(words[0])] + words[1:])
    return out


def git_subcommands(command):
    """コマンドの中の git のサブコマンド（git -C x push の push）。引数・メッセージの中の語は数えない"""
    subs = []
    for seg in re.split(r"&&|\|\||;|\|", command):
        try:
            words = shlex.split(seg)
        except ValueError:
            # 引用符が閉じていない：控えめに、文面で探す
            m = re.search(r"\bgit\s+(?:-\S+\s+(?:\S+\s+)?)*(\w[\w-]*)", seg)
            if m:
                subs.append(m.group(1))
            continue
        while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
            words = words[1:]
        if not words or os.path.basename(words[0]) != "git":
            continue
        i = 1
        while i < len(words) and words[i].startswith("-"):
            i += 2 if words[i] in ("-C", "-c", "--git-dir", "--work-tree") else 1
        if i < len(words):
            subs.append(words[i])
    return subs


def main():
    data = json.load(sys.stdin)
    if data.get("tool_name") != "Bash":
        return
    command = (data.get("tool_input") or {}).get("command", "")
    cwd = data.get("cwd") or os.getcwd()

    if any(w[0] == "killall" or (w[0] == "pkill" and any(re.match(r"^-[a-zA-Z]*f", a) or a == "--full" for a in w[1:]))
           for w in commands_of(command)):
        decide("deny", "pkill -f・killall は、コマンドの文面で探すので、このコマンドを動かしているシェルにも当たります"
                       "（HAR-005）。pgrep -fa で番号を確かめてから kill <番号> で止めてください"
                       "（.claude/hooks/command-guard.py が止めています）。")
        return

    if "push" in git_subcommands(command):
        decide("ask", "push は、実行する前に利用者の確認を取ります（CLAUDE.md「確認を取ること」）。")
        return
    if re.search(r"(^|[;&|\s])gh\s+(workflow\s+run|release\s+(create|edit|delete|upload)|repo\s+(create|edit|delete|rename|archive))\b", command):
        decide("ask", "公開・リポジトリの設定につながる操作は、実行する前に利用者の確認を取ります（CLAUDE.md「確認を取ること」）。")
        return

    outside = outside_paths_of_rm(command, cwd)
    if outside:
        decide("ask", f"このリポジトリとセッションの一時ディレクトリの外を rm -r で消そうとしています（{', '.join(outside)}）。"
                      "消してよいかを利用者に確かめます。")


if __name__ == "__main__":
    main()
