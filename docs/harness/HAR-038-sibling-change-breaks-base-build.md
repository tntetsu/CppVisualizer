# HAR-038：画面の作業ブランチが変わると、ビルドと test:dom の比べる相手のビルドが落ちる

- 日付：2026-12-07
- 状態：済み

## 起きた失敗

画面の作業ブランチ（`../JSVisualizer-multilang`）で、JSInterpreter の Phase 5 の 5-2（JS の画面を新しいエンジンに置き換える。JSVisualizer の `a88ca48`）がコミットされた。JS の言語プロファイル `src/lang/javascript.js` が、新しいエンジンの `describeValue`・`flowOf` も読み込むようになった。

このリポジトリの手元のビルドは、画面を作業ツリーのまま読む（`file:` の参照）。JS のエンジンは C・C++ の画面に要らないので、代わりに何もしないもの（stub）を入れていて、そこが出す名前は `JSDebugger`・`ExecutionError` の 2 つだけだった。そのため：

1. ビルドが落ち、`coverage:check` で画面のテスト 4 つ（ADR-008 の例）が落ちた。初めは「画面の側の作業中の変更だから、待てば直る」と読み誤った（コミット済みで、待っても直らない）
2. stub に 2 つを足しても、`test:dom` は比べる相手（HEAD）を HEAD の `scripts/build.mjs` でビルドするので、比べる相手のビルドが同じ理由で落ちた

CI は画面をタグで取るので、まだ起きていない。画面のタグを上げたときに同じことが起きる。

## 変えた仕組み

- `scripts/build.mjs`：stub に `describeValue`・`flowOf` を、何もしない関数として足した（C・C++ の画面は JS の言語プロファイルを使わないので、表示は変わらない）
- `scripts/capture-dom.mjs`（`test:dom`）：比べる相手を比べる相手の `scripts/build.mjs` でビルドできないときだけ、今の `scripts/build.mjs` でビルドし直し、そのことを表示する。エンジン・言語プロファイル・サンプルは比べる相手のまま

## 確かめ方

- `node scripts/build.mjs` が通る
- `npm run test:dom`：「比べる相手の scripts/build.mjs ではビルドできないので、今の scripts/build.mjs でビルドします」と出て、全サンプルが同じ

## 追記（2026-12-07）：名前を手で書かず、画面が読み込む名前を集める

ほかの言語（Go・Python・Java）に写す前に、利用者と相談して直し方を変えた。JSInterpreter の Phase 5 の 5-3（流れと Promise の見せ方）で、JS の言語プロファイルがエンジンから読む名前がまた増えるかもしれない。stub に名前を手で足す形のままだと、そのたびに 4 つの言語のビルドが落ちる。

- `scripts/build.mjs`：`engineStub(dir)` が、画面のソース（`node_modules/js-visualizer/src` の下の `.js`。入れ子のディレクトリも）が `interpreter.bundle.js` から import する名前を集め（`as` の別名は元の名前に）、すべて何もしない形で出す。大文字で始まる名前はクラス（`…Error` は `Error` を継ぐ。`instanceof` で使うため）、ほかは `undefined` を返す関数
- `tests/harness.test.js`：入れ子・`as`・ほかの import・`.js` でないファイルを置いた一時的なディレクトリで、出す名前がそろい、読み込めること
- わざと壊す確認に 2 通り（`as` の別名を名前と読む・入れ子を見ない）
