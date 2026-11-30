# Phase 3（C の言語プロファイル）報告書（2026-11-30）

[開発計画書](development-plan.md) 4 節 Phase 3 の結果。目的は、C の値を C の書き方で画面に見せること（値の見せ方・色分け・実行トレースの行・エラーメッセージの英語化）。色分け（`syntaxTokens`）と実行トレースの行（`traceRowTypes`）は Phase 0〜1 で済んでいたので、この Phase では、Phase 1・2 の報告書に残った値の見せ方の課題と、英語表示・解放し忘れの知らせ方を仕上げた。

## 1. 結論

**C の値が C の書き方で表示される。** 決定は [ADR-006](adr/ADR-006-value-display-phase3.md)。利用者に見える例 5 つをテストにした（`tests/adr-examples.test.js`、直す前のコードで失敗することを確かめた）。**画面（JSVisualizer の作業ブランチ）と共通コアは変えていない**。エンジンの記録と言語プロファイルだけで直したので、JS・Python・Java の画面には影響しない。

| 課題（出どころ） | Phase 3 の結果 |
|---|---|
| 式評価のビューで `arr[j + 1]` が `&arr[0][1]` と読める（phase1-report 4 節） | 後置の演算子の左のポインタにかっこ：`(&arr[0])[2] = 1` |
| 配列を関数に渡す式で、配列の中身が見える（`bubble_sort({5, 3, 8, 1, 2}, 5)`） | 先頭の要素へのポインタ：`bubble_sort(&arr[0], 5)`。呼ばれた側の `arr` と一致 |
| 2 次元配列の 1 つ先が `&m[2]`（行へのポインタに見える。phase1-report 4 節） | `&m[1][3]` |
| `static` の変数がふつうのローカル変数と同じ見た目（phase2-report 4 節） | 型の欄に `static int` |
| 解放し忘れを画面で知らせていない（phase2-report 4 節） | 終わったとき、コンソールの最後に注意の行（オレンジ）。画面の言語で、英語は LeakSanitizer に寄せる |
| 英語表示の実行時エラー | `Runtime error (line 8): index 3 out of bounds for type 'int [3]'`（gcc・ASan・UBSan の文面。Phase 0〜2 で済み。英語の画面で撮って確かめた） |

## 2. 作ったもの

- `src/engine/interpreter.js`：`CRecorder`（共通コアの Recorder を受け継ぎ、式の値に見せ方の印を付ける）
- `src/engine/check.js`：式のノードに印（`postfixOperand`・`showDecayed`）
- `src/lang/c.js`：かっこの付いたポインタの書き方、画面の言語を渡すデバッガー（`CVisualizerDebugger`）
- `src/engine/c-debugger.js`：解放し忘れの知らせ（`leakNotice`）
- `src/engine/memory.js`：1 つ先のポインタの書き方
- サンプル 14（二分木）：終わりに木を解放する `free_tree` を足した
- ハーネス：撮影の道具に表示の言語（`--lang en`）。わざと壊す確認は 34 通り

## 3. 画面の回帰テスト

`npm run test:dom` で 25 本のうち 16 本の表示が変わった。すべて意図したもの：式評価のビューの配列の受け渡し・かっこ（14 本）、`12_static_local` の `static int`、`14_binary_tree` の `free_tree`。

## 4. 残った課題

- 止めない警告（`if (x = 1)`・使わない変数）を「注意」として見せるか：見せるならエンジンの検査で集め、解放し忘れと同じくコンソールの注意の行にできる。授業で使ってみてから決める
- メモリのビューで、終わった時点で解放し忘れた領域を描くか（画面の変更になる。台帳 XR-005。済み：下の追記）
- 式評価のビューで、名前のない箱（malloc の領域）を指すポインタは `(→[0])[i]` と書かれる。読みやすさは使ってみてから

## 5. 計画への反映

- 開発計画書の Phase 3 を「済み」にした。次は **Phase 4（C のアプリ）**：マニュアル（日本語・英語）、デプロイ（`…/CppVisualizer/c/`）、公開の判断。サンプルは Phase 2 で 25 本にし、全サンプル × 全タブのブラウザのエラー 0 件は確かめてある

## 6. 再現方法

```bash
npm test                    # 417 件
npm run coverage:check      # 理由のない行 0
npm run test:dom            # HEAD と作業中のソースの表示の比較
npm run mutation:check      # 34 通り
node scripts/shot.mjs 05_bubble_sort --human 20 --tab exprtrace -o 出力.png    # (&arr[0])[2]
node scripts/shot.mjs 12_static_local --human 11 --tab memory --lang en -o 出力.png
```

## 追記（2026-11-30）：注意と、解放し忘れた領域の描き方

報告書の 4 節に残した 2 つを、利用者の依頼で続けて行った。

- **注意**（[ADR-007](adr/ADR-007-notices.md)）：gcc が `-Wall` で警告するが意味は決まっている書き方（`if (x = 1)`・`if (…);`・字下げだけの本体・使わない変数・値を返さずに終わる関数など 12 種）を、実行は止めずに、コンソールの最初の行として見せる。行と英語の文面は gcc の警告と同じ（`tests/notices.test.js` が `tests/notices/` の 13 本・サンプル・比較のケースで比べる）
- **解放し忘れた領域**（ADR-006 の追記）：終わった時点のメモリのビューで、どこからも指されていない `malloc` の領域を、オレンジの枠と `(not freed)` で描く。画面（JSVisualizer の作業ブランチ）に、言語プロファイルの省略できる関数 `unreachable`・`leaked` を足した。JS・Python・Java の画面が変わらないことを `scripts/check-siblings.mjs` で確かめ、タグを付けた
- **見つけて直した不具合**：画面は変数の値を JSON にして「変わった」かを比べるが、自分自身を指す構造体の型（`struct Node *next`）が循環していて JSON にできず、連結リスト・二分木のポインタがいつも「変わった」と印を付けられていた（Phase 0 から）。型を JSON にするときは型の名前にした。全サンプルの値が JSON にできることをテストにした（`tests/value-model.test.js`）
- `npm test` 499 件。わざと壊す確認 37 通り
