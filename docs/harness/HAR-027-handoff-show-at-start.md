# HAR-027: 引継ぎを読む側は、CLAUDE.md の文章頼みだった

- 日付: 2026-12-01
- 状態: 済み

## 起きたこと

引継ぎ（`docs/handoff.md`）を書く側は、Stop の hook（HAR-020）が強制している。読む側は、CLAUDE.md の「作業を始めるときは、まず docs/handoff.md を読む」という文章だけだった。JavaVisualizer のセッションが、このリポジトリから写したハーネスに、セッションの始まりに引継ぎを見せる hook を足した（JavaVisualizer の HAR-007）。利用者の依頼で、こちらにも入れる。

## 変えた仕組み

- SessionStart の hook [`.claude/hooks/handoff-show.py`](../../.claude/hooks/handoff-show.py)（JavaVisualizer のものを写した）：引継ぎの「## 0」の見出しから次の「## 」の前までを出す。SessionStart の hook の標準出力は、セッションの始まりのコンテキストに入る。引継ぎがない・節がないときは何も出さない。120 行で切る（引継ぎは 80 行まで。HAR-021）
- `.claude/settings.json` に登録した（台帳の hook と並べる）
- CLAUDE.md の「まず引継ぎを読む」に、hook が見せることを書き添えた

## 確かめ方

- `tests/harness.test.js`（HAR-027）：「0. 最新」の節だけを出し、前書き・古い節は出さない。引継ぎがなければ何も出さない。設定に登録している
- わざと壊す確認（mutation）に 1 通り：古い節まで見せる

## 教訓

書く側だけを強制しても、読まれなければ引継ぎは効かない。書く・読むの両方を仕組みにする（07 章の C3）。写した先で生まれた改善も、正の側に戻す。
