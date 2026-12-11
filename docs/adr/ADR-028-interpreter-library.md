# ADR-028: インタープリター単体の配布（c-interpreter・cpp-interpreter）

- ステータス: 採用（2026-12-12、田中さん「ADR-028 の案のとおりで実装を進めてください」。計画 [library-plan.md](../library-plan.md) の 3 節（2026-12-11 に採用）を決定の形に書いたもの）
- 日付: 2026-12-11
- 関係：計画は [library-plan.md](../library-plan.md)。言語に依存しない決めごとは PyVisualizer の [multilang-plan.md](../../../PyVisualizer/docs/multilang-plan.md) の 8 節と [ADR-019](../../../PyVisualizer/docs/adr/ADR-019-interpreter-library.md)、Java の例は JavaVisualizer の [ADR-017](../../../JavaVisualizer/docs/adr/ADR-017-interpreter-library.md)。値の表現は [ADR-002](ADR-002-memory-model.md)、未定義動作は [ADR-004](ADR-004-undefined-behavior-and-checks.md)、C++ を同じエンジンで扱うことは [ADR-009](ADR-009-cpp-in-the-same-engine.md)

## 背景

CppVisualizer のエンジン（`src/engine/`）を、画面とは別に「C・C++ のインタープリター単体」として配る。ねらいは Python・Java と同じで、教育の研究者・教材の作り手が、ブラウザだけで C・C++ のプログラムの実行過程（式の評価の単位のトレース）を受け取り、自分の可視化・自動採点・学習ログの分析に使えるようにする。C/C++ では、未定義動作を種類つきで受け取れることと、メモリを箱と矢印の形で受け取れることが特に役に立つ。

言語に依存しない決めごと（multilang-plan.md の 8 節）は、そのまま使う：置き場所はこのリポジトリ・npm に出さない（Pages の `lib/` と GitHub Release）・export の名前（`run`・`createDebugger`・`toJSON`・`repr`・`typeName`・`traceToJSON`・`VERSION`・`BUILD`）・`run` は投げない・`error` は `{ type, message, line, column }`・上限とエンジンの誤りでは `error.type` が null・既定の言語は英語・`0.MINOR.PATCH`・Pages の `lib/` には Release に出した版だけ・前の Release と比べる道具・Release の作成は毎回確認。

今のエンジンをそのまま約束できない理由（[library-plan.md](../library-plan.md) の 2 節）：

- `runC` は、構文・コンパイルエラーで `CSyntaxError`・`CCompileError` を、実行時の誤りで共通コアの `ExecutionError` を投げる
- トレースの値は内部の表現（ポインタは `CPtr`、配列は印つきの JS 配列、構造体は `CStruct`、未初期化は `UNINIT` など。ADR-002）で、そのままでは JSON にできない
- 英語の文面は、ページで 1 つの表（上限 2,000 件）に入れて画面が引いている（Java と同じ）
- 実行時の誤りの種類 `kind: 'other'` に、学習者の誤り・C++ の例外・「まだ対応していません」が混ざっている
- 画面の言語プロファイル（`src/lang/c.js`）は、読み込むと `BigInt.prototype.toJSON` を書き換える

## 決定

### 1. 配布物は C と C++ の 2 つ、版と Release は 1 つ

- ライブラリ：`c-interpreter.js`（C17 として読む）・`cpp-interpreter.js`（C++ として読む）。中身は同じエンジンで、export も同じ
- CLI：`c-interpreter-cli.mjs`・`cpp-interpreter-cli.mjs`（CLI の名前で言語が決まる）
- 利用例：`lib/example.html` 1 枚（C と C++ を選ぶ欄）
- Pages：`…/CppVisualizer/lib/` に `c-interpreter-X.Y.Z.js`・`cpp-interpreter-X.Y.Z.js` と最新の写し
- Release：タグ `cpp-interpreter-vX.Y.Z` 1 つに 4 つのファイルを添付。`VERSION` は両方で同じ。`BUILD.language` が `'c'`・`'cpp'`

C か C++ かを選ぶ引数は置かない（`lang` はメッセージの言語の名前で、API を Python・Java と同じに保つため。また、選び忘れると C の `int *a = malloc(…)` が C++ のコンパイルエラーになる）。

### 2. プログラムの形

`source` は 1 つのファイルの中身。`main` が要る。`#include` は標準のヘッダーだけ。コマンドラインの引数は渡せない。

### 3. status と error

| 起きたこと | `status` | `error.type` | `error.message`（英語） |
|---|---|---|---|
| 構文エラー（字句の誤りも） | `syntax-error` | `SyntaxError` | gcc の文面 |
| まだ対応していない構文・ヘッダー | `syntax-error` | `Unsupported` | `goto is not supported yet` など |
| コンパイルエラー（静的な検査） | `syntax-error` | `CompileError` | gcc の文面 |
| 未定義動作・本物でも異常終了する誤り | `runtime-error` | `UndefinedBehavior:<種類>` | AddressSanitizer・UBSan に寄せた文面 |
| 捕まえられなかった C++ の例外 | `runtime-error` | 投げた型の名前（`std::out_of_range`） | `what()` の文面（ないときは null） |
| 実行中に見つけた「まだ対応していません」 | `runtime-error` | `Unsupported` | `std::vector::emplace_back is not supported yet` など |
| 呼び出しが深すぎる | `runtime-error` | `StackOverflow` | `stack overflow` |
| ステップ数の上限 | `step-limit` | null | `Execution stopped: exceeded the maximum of N steps` |
| エンジンの誤り | `internal-error` | null | JS の誤りの文面 |

- 日本語（`lang: 'ja'`）は、エンジンの説明から「構文エラー（N行目）: 」などの前置きを除いた本文
- 未定義動作の種類：`out-of-bounds`・`use-after-free`・`double-free`・`bad-free`・`uninit`・`null`・`dangling`・`overflow`・`div-zero`・`pointer`（別の箱どうしのポインタの引き算など）・`missing-return`（値を返す関数が `return` せずに終わった）・`other`
- エンジンの `kind: 'other'` の 24 か所を分け直す（`Unsupported`・C++ の例外・`pointer`・`missing-return` など）。`CRuntimeError` に欄 `cppType`・`what` を足す。画面の表示は変えない
- `exit(3)`・`return 3;` で終わったときは `status: 'ok'`、結果の `exitCode` が 3
- `runtime-error`・`step-limit` でも、そこまでの `trace`・`output` を返す。`maxSteps` の既定は 100,000
- 捕まえない未定義動作（`library.md` に書く）：順序の決まっていない読み書きは静的な検査で見つかる形だけ、型の違うポインタを通した読み書き・`union` は「まだ対応していません」、データ競合（スレッドがない）。評価の順序が決まっていないだけのものは左から評価する（ADR-003）

### 4. 英語の文面は誤りの欄から作る

表の層は `registerEnglish` の表を引かない。構文エラーは `gcc` 欄（字句の誤りは `english`）、コンパイルエラーは `gcc` 欄、実行時の誤りは `english` 欄、捕まえられなかった例外は `what`、上限は共通コアの `[MaxSteps]` の印から表の層が作る。

### 5. 値の JSON の形

| C/C++ | JSON |
|---|---|
| `char` の 3 種 | `{ "type": "char", "code": 97, "value": "a" }`（`value` は表示できる ASCII のときだけ） |
| `short`・`int`・`unsigned int`・`enum` の値 | 数そのまま |
| 8 バイトの整数 | `{ "type": "int64", "value": "…" }`（いつもこの形） |
| `float`・`double` | 数そのまま。`NaN`・`Infinity`・`-Infinity` は `{ "type": "double", "value": "NaN" }` |
| `bool` | `true`・`false` |
| ヌルポインタ | `null` |
| 未初期化 | `{ "type": "uninit" }` |
| ポインタ | `{ "type": "pointer", "to": "int", "target": 箱, "offset": 4, "path": "[1]", "address": "0x7ffc…" }` |
| 変数を指すポインタ | `{ "type": "pointer", "to": "int", "variable": "x", "frame": 1 }`（グローバル変数は `frame: null`） |
| 関数へのポインタ・組み込みの関数 | `{ "type": "function", "name": "add" }` |
| 配列（箱） | `{ "type": "array", "elemType": "int", "id": 1, "region": "stack", "items": [...] }` |
| 構造体・クラス（箱） | `{ "type": "struct", "class": "Point", "id": 2, "region": "stack", "attrs": {...} }` |
| `malloc`・`new` の領域 | 上の形に `"region": "heap"`・`"alloc": "malloc"`（`new`・`new[]`）。解放したら `"freed": true` |
| `std::string` | `{ "type": "string", "value": "hello" }` |
| `std::vector` | `{ "type": "list", "class": "vector<int>", "items": [...] }` |
| `std::map` | `{ "type": "map", "class": "map<string, int>", "entries": [[k, v], ...] }` |
| 参照 | ポインタと同じ形で `"type": "reference"` |
| イテレーター | `{ "type": "iterator", "class": "vector<int>::iterator", "index": 2 }` |
| ラムダ式 | `{ "type": "lambda", "name": "lambda#1" }` |
| 例外のオブジェクト | `{ "type": "exception", "class": "std::out_of_range", "message": "…" }` |
| `cout`・`cin`・`endl` | `{ "type": "stream", "name": "cout" }`・`{ "type": "manipulator", "name": "endl" }` |

- 箱の `id` は**エンジンの箱の番号で、実行を通して同じ**。箱にはいつも付け、同じイベントで 2 度目からは `{ "type": "ref", "id": 1 }`。箱の欄 `region` は `stack`・`heap`・`static`・`rodata`、`freed`・`dead` は true のときだけ
- `int` と `double` は値では区別しない（型はイベントの `types`・配列の `elemType` で）
- 表にない値は `{ "type": "unknown" }`。全部の題材・`tests/cases/` のトレースに `unknown` が出ないことをテストにする
- `toJSON` は利用者のコードを呼ばない

### 6. repr・typeName

- `repr(value)`：画面と同じ C の書き方（`'a'`・`&a[1]`・`{1, 2, 3}`・`Point{1, 2}`・`"hi"`・`?`）。利用者のコードを呼ばないので、第 2 引数はない（Python と同じ形）
- `typeName(value)`：型を持つ値（配列・構造体・ポインタ・`char`・`std::string`・`vector`・`map`）は型の名前。値だけでは型の決まらない数は null

### 7. トレースの欄・結果の欄

- イベントの欄は 8 節の 4 と同じ。`env` を出すときは、Java と同じ `types`（`env` にある名前 → 宣言の型）を足す
- 結果に `exitCode`（誤りで止まったときは null）と `leaks`（`{ bytes, line, type, alloc }` の並び）を足す
- `output` は Python・Java と同じく出力の行の配列（標準出力のバイトを UTF-8 として読み、改行で分ける。`printf` と `cout` の出力を出した順に。最後の行が改行で終わっていなくても 1 行）。案では「文字列」と書いていたが、実装で Python・Java の形（8 節の決めごと 2）に合わせた（2026-12-12）。`consoleLogs` には、画面と同じく注意と解放し忘れの知らせを `lang` の言語で入れる
- 最後のイベントの `leaked`・`frameEnvs`・`globalBlockVars` は書かない

### 8. 表の層は画面の言語プロファイルを読み込まない

`src/lib/` は `src/lang/` を読み込まない（`BigInt.prototype.toJSON` を書き換えるため）。配布物を import しても `BigInt.prototype` が変わらないことをテストにする。値の書き方に要る関数（ポインタ・`char` の書き方）は、読み込まずに済む所へ移すか写す。

### 9. 比べる道具は Java の 0.1.1 の形

`scripts/compare-lib-release.mjs` は、イベントごとに `traceToJSON([ev])` をハッシュへ足す形で書く（トレース全体を 1 つの文字列にすると、大きいトレースで JS の文字列の上限を超える。PyVisualizer の道具は台帳 XR-058）。C と C++ の 2 つのライブラリを両方比べる。

### 10. Known Limitations は本物と比べて数える

- C：`gcc -std=c17 -aux-info` で標準ヘッダーが宣言する関数を取り出し、エンジンの「使える」（`BUILTINS`）・「まだ対応していません」（`UNSUPPORTED_LIBRARY`）・どちらにもない、に振り分ける
- C++：`gdb` の `ptype`（`std::string`・`std::vector<int>`・`std::map<int, int>`）でメンバー関数の一覧を取る。`<algorithm>` などの関数は、手で写した一覧を g++ でコンパイルできることで確かめる
- 取り出す道具は `tests/tools/` に置いて手元で流し、結果は `tests/library-limits.json` に固定する。テストは、どちらにもない名前が増えていないことと、表の各行の例が本当に扱えないことを確かめる
- 調べる中で見つけたエンジンの抜けは、0.1.0 では Known Limitations に書き、直すかは田中さんに尋ねる。今わかっているもの：`isblank` などが「宣言されていません」になる、可変長引数の関数（台帳 XR-052）、構造化束縛（台帳 XR-054）。台帳 XR-049 の `<queue>` などはヘッダーの表に、XR-053 の `<thread>` は制限の節に書く

## Python・Java と変えたこと

1. 配布物を 2 つにし、版とタグは 1 つ（決定 1）
2. `error.type` に `Unsupported` と `UndefinedBehavior:<種類>`（決定 3。学習者の誤りとツールの未対応を文字列 1 つで分ける）
3. 結果に `exitCode`・`leaks`（決定 7）
4. 箱の `id` は実行を通して同じ番号で、いつも付ける（決定 5。Python・Java はイベントの中で出てきた順）
5. 浮動小数点の数を包まない・8 バイトの整数は `int64`・`typeName` は数に null（決定 5・6。エンジンが `int` と `double`、`long` と `long long` を値で区別しない）

## 利用者に見える例

例 1（範囲外の読み出し）：

```c
#include <stdio.h>
int main(void) {
    int a[3] = {1, 2, 3};
    int *p = &a[1];
    printf("%d\n", p[2]);
    return 0;
}
```

- `run` の結果：`status` は `runtime-error`、`error` は `{ "type": "UndefinedBehavior:out-of-bounds", "message": "index 3 out of bounds for type 'int [3]'", "line": 5, … }`。`trace` は 5 行目の読み出しの前まで
- 4 行目の宣言のあとのイベントの `env` で、`a` は `{ "type": "array", "elemType": "int", "id": 1, "region": "stack", "items": [1, 2, 3] }`、`p` は `{ "type": "pointer", "to": "int", "target": { "type": "ref", "id": 1 }, "offset": 4, "path": "[1]", … }`。`types` は `{ "a": "int [3]", "p": "int *" }`
- 表示されない：`"type": "unknown"`、JS の関数のソース

例 2（解放し忘れと終了コード）：

```c
#include <stdlib.h>
int main(void) {
    int *q = malloc(sizeof(int) * 4);
    q[0] = 1;
    return 3;
}
```

- `status` は `ok`、`exitCode` は 3、`leaks` は `[{ "bytes": 16, "line": 3, "type": "int [4]", "alloc": "malloc" }]`
- `q` の値は `{ "type": "pointer", "to": "int", "target": { "type": "array", "elemType": "int", "id": 1, "region": "heap", "alloc": "malloc", "items": [1, { "type": "uninit" }, …] }, "offset": 0, "path": "[0]", … }`（箱の番号は例。同じ箱は、どのイベントでも同じ番号）

例 3（C と C++ の違い）：例 2 を `cpp-interpreter.js` の `run` に渡すと、`status` は `syntax-error`、`error.type` は `CompileError`（g++ の `invalid conversion from 'void*' to 'int*'`）。`c-interpreter.js` では動く

同じ例を `tests/adr-examples.test.js`（「ADR-028 例 1〜3」）と `tests/library.test.js` に置く（実装の前に、まだ表の層がないので失敗することを確かめる）。

## 影響

- エンジンの変更は小さい：`CRuntimeError` の `cppType`・`what` の欄と、`kind: 'other'` の分け直し。評価器・静的な検査の振る舞いは変えない（`npm run test:dom` で画面が変わらないことを確かめる）
- 足すもの：`src/lib/`（表の層・値の JSON・版）、`scripts/build-lib.mjs`・`lib-releases.mjs`・`compare-lib-release.mjs`・`scripts/lib/unreleased.mjs`、`scripts/run.mjs` の書き直し、`lib/example.html`、`tests/library.test.js`、Known Limitations の一覧を取り出す道具、`docs/library.md`・`library.en.md`、README（日英）の 1 節、公開のワークフローの 1 行、わざと壊す確認（mutation）の通り、doctor の知らせ
- `scripts/run.mjs` は既定の言語が英語になる。日本語の説明を見るテストには `--lang ja` を渡す
