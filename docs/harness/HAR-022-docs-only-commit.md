# HAR-022: 文書だけのコミットで、文書のテストが失敗したまま push した

- 日付: 2026-11-30
- 状態: 済み

## 起きたこと

「他のリポジトリの参照と更新」の決まりを CLAUDE.md と引継ぎに書いたコミット（`336f4c1`）で、CI が失敗した。引継ぎに agentic-coding-notes のファイルを「agentic-coding-notes の `docs/projects-map.md`」と書いた。文書のテスト（`tests/docs.test.js`）が、それをこのリポジトリの中の docs/projects-map.md として探し、見つからなかった。

コミットの前の hook（`commit-gate.py`）は、`src/`・`tests/` などを変えたときだけ確認（`coverage:check` の印）を求める。文書だけのコミットでは何も確かめないので、文書のテストが流れないまま push した。push のあとの CI で初めて分かり、気づいたのは次の作業（Phase 9）で文書のテストを流したときだった。

## 変えた仕組み

- `commit-gate.py`：CLAUDE.md・`docs/`・README・`manual/` を変えたコミットの前に、文書のテスト（`tests/docs.test.js`・`tests/manual.test.js`。数秒）をその場で流し、失敗したら、失敗したテストの名前を添えて止める。重い確認と違って印を使わない
- hook の中の `node --test` は、`NODE_TEST_CONTEXT` を外して流す（hook のテストの中から動くと、子の `node --test` が結果を親に渡す形になり、失敗しても終了コードが 0 になる。テストを書いていて見つけた）
- `tests/docs.test.js`：直前に「agentic-coding-notes」と書いたパスは、そのリポジトリのファイルとして扱う（Py・Java・JS などの兄弟リポジトリと同じ）
- 失敗の元の引継ぎの書き方を、リンク（`../agentic-coding-notes/…`）に直した

## 確かめ方

- `tests/harness.test.js`（HAR-022）：文書の 4 つの置き場所で、失敗するテストなら止め、通るテストなら止めない。文書でない変更では流さない。止めた理由に失敗したテストの名前がある
- わざと壊す確認（mutation）に 2 通り：文書のテストを流さない、agentic-coding-notes のファイルをこのリポジトリのファイルとして探す

## 教訓

確認を「重いものだけ」仕組みにすると、軽い確認が抜ける。テストのある文書は、コミットの前に必ず流す。軽い確認は印を使わず、その場で流せばよい。
