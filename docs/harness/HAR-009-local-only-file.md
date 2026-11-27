# HAR-009: 手元にだけあるファイルに、テストが頼っていた

- 日付: 2026-11-27
- 状態: 済み（CI の手順）。手元の点検は段階 C（[harness-plan.md](../harness-plan.md) 1-1）

## 起きたこと

CI を最初に動かしたとき、`tests/debugger.test.js` が読み込みの時点で失敗した。画面の `TraceBuilder` を読み込むと、画面の JS の言語プロファイル（`src/lang/javascript.js`）までが読み込まれ、それが `web/interpreter.bundle.js`（JSInterpreter の master から作る。git に入っていない）を読み込む。手元の `../JSVisualizer-multilang` には前に作ったものが残っていたので、手元のテストは通っていた。

## 変えた仕組み

- CI：JSInterpreter の master のタグ（`INTERP_MASTER_REF`）も取得し、`npm run build:interp` で作る（JavaVisualizer の CI と同じ）
- `tests/harness.test.js`：CI の 3 つのタグが、CLAUDE.md の「最新」と同じかを調べる
- 段階 C の `npm run doctor`：手元の兄弟の worktree に、CI と同じものがそろっているか（タグ・作ったファイル）を調べる

## 確かめ方

CI が通る。
