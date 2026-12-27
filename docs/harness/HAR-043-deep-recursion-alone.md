# HAR-043：深い再帰の画面のテストを、単独で流す

- 日付：2026-12-28
- 状態：済み
- 元：台帳 XR-062 の作業の 3 つの確認（2026-12-27）。田中さんの決定「深い再帰の画面テストだけ単独で流す形にしてください」

## 起きた失敗

3 つの確認（`coverage:check`・`test:dom`・`mutation:check`）を同時に流す（HAR-034）と、[`tests/ui-deep-recursion.test.js`](../../tests/ui-deep-recursion.test.js)（呼び出しの深さの上限まで再帰した画面を開く。HAR-033）が、3 回のうち 2 回時間切れになった。単独では通った。この機械の空きメモリが少ないときに起きた。コードの誤りではないのに落ちるので、流し直しが増え、本当の失敗と見分けにくい。

## 変えた仕組み

- [`scripts/lib/alone-tests.mjs`](../../scripts/lib/alone-tests.mjs)：単独で流すテストの一覧（今は 1 つ）。足すときはここだけを変える
- ふだん（`npm test`・`coverage:check`・`mutation:check`。CI も）：ほかのテストが終わってから、このテストを 1 つだけ流す。使い方は前と同じ
- 3 つの確認を同時に流すとき：`coverage:check` と `mutation:check` に `--defer-alone` を付けて後回しにし、3 つとも終わってから `npm run test:alone` を流す（[`scripts/test.mjs`](../../scripts/test.mjs)）。同じテストを使う、わざと壊す確認（mutation）の通り（呼び出しの深さの上限をなくす）も、そこで流す
- 流し忘れを止める：`--defer-alone` の `coverage:check` は、途中の印（`coverage-part`）だけを書く。`test:alone` が通り、ソースが変わっていなければ、コミットに要る印（`coverage`）になる。それまでは `commit-gate.py` がコミットを止める。後回しにした通りも、わざと壊す確認の印がないので止まる
- 後回しにした通りがあれば、`mutation:check -- --all` でも「全部を流した日時」は書かない

## 確かめ方

- `tests/harness.test.js`：並べて流すテストと単独で流すテストを合わせると `tests/` のテスト全部になる。後回しにしただけではコミットが止まり、`test:alone` の後は通り、ソースが変わっていたら印を仕上げない
- わざと壊す確認に 3 通り（ほかと並べて流す・後回しでも全部の印を書く・ソースが変わっても印を仕上げる）

## 結果（2026-12-28）

`--defer-alone` で 3 つを同時に流し、続けて `npm run test:alone` を流して、すべて通った（1 回）：

| 確認 | 終わるまで | 結果 |
|---|---|---|
| `coverage:check` | 160 秒 | 理由のない行 0 |
| `mutation:check` | 371 秒 | 変わった 44 通りをすべて見つけた |
| `test:dom` | 623 秒 | 67 本・4757 件同じ |
| `test:alone`（3 つの後） | 29 秒 | 通った |

3 つを同時に流している間の空きメモリの最小は約 1.5 GB。単独でも約 29 秒かかる重いテストである。

JavaVisualizer・PyVisualizer・GoVisualizer に写すことは、台帳 XR-066。
