# c-interpreter・cpp-interpreter：C・C++ のインタープリター単体（ライブラリ・CLI）

> [English](library.en.md)

CppVisualizer のエンジンを、画面とは別に「C・C++ のインタープリター単体」として配るもの（[ADR-028](adr/ADR-028-interpreter-library.md)）。C・C++ のプログラムを**ブラウザだけで**実行し、実行の過程（トレース）を**式の評価の単位で**返す。自分の可視化・自動採点・学習ログの分析に組み込める。

- **未定義動作を、止めて説明する**：範囲外の添字・解放後の使用・二重解放・未初期化の値の読み出し・ヌルポインタの参照・符号付き整数のあふれなどを、種類つき（`UndefinedBehavior:out-of-bounds` など）で返す。本物の処理系では結果が決まらず「たまたま動く」誤りを、自動採点で見分けられる
- **メモリを箱と矢印の形で受け取れる**：ポインタは「どの箱の、どこ」を指すかで書き、箱の番号は実行を通して同じ。解放した箱・スコープが終わった箱・解放し忘れた領域も分かる
- 中身は CppVisualizer の画面と同じエンジン（本物の gcc・g++ と出力・終了コード、gdb で変数の状態の変化を比べるテストで確かめている）。英語のエラーは gcc・g++ と同じ文面
- 配布物は C 用（`c-interpreter.js`）と C++ 用（`cpp-interpreter.js`）の 2 つ。中身は同じエンジンで、C として読むか C++ として読むかだけが違う。API は同じ
- **0.x の版では、トレースの形式は変わりうる**。研究で結果を再現したいときは、版を固定した URL を使う

## 使い方

### ブラウザ

1 つの ES モジュールで、ほかに何も要らない（共通コアと `@lezer/cpp` を中に含めている）。

```html
<script type="module">
  import { run, createDebugger, toJSON } from 'https://tntetsu.github.io/CppVisualizer/lib/c-interpreter-0.1.24.js';

  const result = run(`#include <stdio.h>
int main(void) {
    int x = 1 + 2 * 3;
    printf("%d\\n", x);
    return 0;
}`);
  console.log(result.status);        // 'ok'
  console.log(result.output);        // ['7']
  console.log(result.exitCode);      // 0
  console.log(result.trace.length);  // 式の評価の単位のイベントの数
</script>
```

| URL | 中身 |
|---|---|
| `https://tntetsu.github.io/CppVisualizer/lib/c-interpreter-X.Y.Z.js`・`cpp-interpreter-X.Y.Z.js` | その版（変わらない。研究にはこちら） |
| `https://tntetsu.github.io/CppVisualizer/lib/c-interpreter.js`・`cpp-interpreter.js` | 出した最新の版（版を上げると中身が変わる） |
| `https://tntetsu.github.io/CppVisualizer/lib/example.html` | 最小の利用例（C と C++ を選んで実行し、トレースを表にする。HTML 1 枚） |

### Node

[GitHub の Release](https://github.com/tntetsu/CppVisualizer/releases)（タグ `cpp-interpreter-vX.Y.Z`）から `c-interpreter-X.Y.Z.js`・`cpp-interpreter-X.Y.Z.js` を取ってきて import する（npm にはまだ出していない。Node 22 以上）。

```js
import { run } from './cpp-interpreter-0.1.24.js';
const { status, output, error } = run(source, { stdin: '3 4\n' });
```

### CLI

Release の `c-interpreter-cli-X.Y.Z.mjs`・`cpp-interpreter-cli-X.Y.Z.mjs`（ライブラリを中に含めた 1 ファイル）。**言語は CLI の名前で決まる**（ファイルの拡張子は見ない）。

```bash
node c-interpreter-cli-0.1.24.mjs main.c                    # 出力を表示する
node c-interpreter-cli-0.1.24.mjs main.c input.txt          # scanf が input.txt を読む（--stdin input.txt も同じ）
node cpp-interpreter-cli-0.1.24.mjs main.cpp --trace out.json   # トレースを JSON で書く（traceToJSON の形）
```

| 選択肢 | 意味 |
|---|---|
| `--stdin FILE` | `scanf`・`cin` が読む入力のファイル（2 つ目の引数と同じ） |
| `--lang en\|ja` | エラーメッセージ・注意の言語（既定 `en`） |
| `--max-steps N` | 記録するイベントの数の上限（既定 2,000,000） |
| `--trace FILE` | `{ version, language, status, output, error, exitCode, leaks, trace }` を JSON で書く |
| `--no-env` | `--trace` で、各イベントの変数（`env`）と型（`types`）を省く |
| `--version` | 版を表示する |

入力のファイルを省くと、`main.stdin` があれば読む。プログラムの出力は標準出力、エラー・注意・解放し忘れとイベントの数は標準エラーに出す。英語のエラーは本物と同じ形（構文・コンパイルエラーは `main.c:5:5: error: expected ',' or ';' before 'return'`、未定義動作は UBSan の形 `main.c:8:20: runtime error: index 2 out of bounds for type 'int [2]'`、捕まえられなかった C++ の例外は `terminate called after throwing an instance of 'std::out_of_range'` と `what():` の 2 行）。終了コードは、正常に終わったらプログラムと同じ（`main` の戻り値・`exit` の引数）、誤り・上限で 1、使い方の誤りで 2。リポジトリの中では `node scripts/run.mjs` が同じもの（拡張子 `.cpp` なら C++）。

## API

約束するのは、次の export だけ（`c-interpreter.js`・`cpp-interpreter.js` で同じ）。エンジンの内部（値の内部の表現・AST の中身）は約束しない。

| export | 内容 |
|---|---|
| `run(source, options?)` | 実行して結果を返す。**プログラムの誤り（構文・コンパイル・未定義動作・例外）では投げない** |
| `createDebugger(result)` | `run` の結果からステップ実行の道具を作る（エラーで止まったトレースでも作れる） |
| `toJSON(value)` | トレースの値を、JSON にできる決まった形にする（下の「値の JSON の形」） |
| `repr(value)` | 値の C の書き方（画面と同じ。`'a'`・`&a[1]`・`{1, 2, 3}`・`Point{1, 2}`・`"hi"`・`?`）。利用者のコードを呼ばない |
| `typeName(value)` | 値の型の名前（`int [3]`・`struct P`・`int *`・`vector<int>`）。値だけでは型の決まらない数は `null` |
| `traceToJSON(trace, options?)` | トレース全体を JSON にできる形にする（学習ログの保存用） |
| `VERSION` | 版（`'0.1.24'`。C と C++ で同じ） |
| `BUILD` | 作ったときの情報 `{ version, core, coreCommit, commit, source, language }`（共通コアのタグとコミット、CppVisualizer のコミット、`'c'`・`'cpp'`） |

### run(source, options?)

`source` は 1 つのファイルの中身。`main` が要る。`#include` は標準のヘッダーだけ（自作のヘッダー `#include "…"`・複数のファイルは扱わない）。コマンドラインの引数（`argv`）は渡せない。

| 選択肢 | 既定 | 意味 |
|---|---|---|
| `maxSteps` | 100,000 | 記録するイベントの数の上限（止まったときのトレースは、上限の近くで、少し多いことがある）。超えたら `status: 'step-limit'` で止まる（無限ループの対策） |
| `stdin` | `''` | `scanf`・`getchar`・`fgets`・`cin` が読む文字列。読んだ入力は出力に入らない（本物に標準入力をパイプで渡したときと同じ） |
| `lang` | `'en'` | エラーメッセージ・注意の言語。`'en'` は gcc・g++ と同じ文面、`'ja'` は初学者向けの日本語の説明 |

結果 `{ status, source, trace, output, consoleLogs, error, exitCode, leaks }`：

| 欄 | 内容 |
|---|---|
| `status` | `'ok'`・`'syntax-error'`（構文エラー・コンパイルエラー・まだ対応していない構文）・`'runtime-error'`（未定義動作・捕まえられなかった例外など）・`'step-limit'`・`'internal-error'`（エンジンの誤り。見つけたら知らせてほしい） |
| `trace` | イベントの配列（下の「トレースの形式」）。エラーのときも止まるまでのものを返す。`syntax-error` では空 |
| `output` | 出力の行の配列（標準出力のバイトを UTF-8 として読み、改行で分ける。`printf` と `cout` の出力を出した順に。最後の行が改行で終わっていなくても 1 行） |
| `consoleLogs` | 出力の断片 `{ atIndex, level: 'log', text, eol }` と、注意 `{ atIndex: 0, level: 'warn', text }`（gcc が警告するが止めない書き方。`if (x = 1)`・使わない変数など）・解放し忘れの知らせ（最後のイベントに、LeakSanitizer に寄せた文面）。`atIndex` は出力したイベントの位置 |
| `error` | `null`、または `{ type, message, line, column }`（下の表）。`message` は種類と行を含まない本文（文面は版で変わりうる） |
| `exitCode` | `main` の戻り値・`exit()` の引数（0〜255）。誤りで止まったときは `null` |
| `leaks` | 終わったときに解放していない領域 `[{ bytes, line, type, alloc }]`（`alloc` は `'malloc'`・`'new'`・`'new[]'`） |

| 起きたこと | `status` | `error.type` | `error.message`（`'en'`） |
|---|---|---|---|
| 構文エラー | `syntax-error` | `'SyntaxError'` | gcc の文面（`expected ';' before '}' token`） |
| まだ対応していない構文・ヘッダー・関数 | `syntax-error` | `'Unsupported'` | `the address of a label (&&label) is not supported yet`・`the header <stdint.h> is not supported yet` など |
| コンパイルエラー（静的な検査。gcc より厳しく止めるものを含む） | `syntax-error` | `'CompileError'` | gcc・g++ の文面（`invalid conversion from 'void*' to 'int*' [-fpermissive]`） |
| 未定義動作・本物でも異常終了する誤り | `runtime-error` | `'UndefinedBehavior:<種類>'`（下の表） | AddressSanitizer・UBSan に寄せた文面（`index 3 out of bounds for type 'int [3]'`） |
| 捕まえられなかった C++ の例外 | `runtime-error` | 投げた型の名前（`'std::out_of_range'`・`'int'`・自作のクラスの名前） | `what()` の文面（ないときは `null`） |
| 実行中に見つけた「まだ対応していません」 | `runtime-error` | `'Unsupported'` | `access to an object of type 'int' through a pointer to 'char' is not supported` など |
| 成り立たない `assert`（0.1.21 から。[ADR-051](adr/ADR-051-assert.md)） | `runtime-error` | `'AssertionFailed'` | 本物と同じ文面（``Assertion `n > 0' failed.``）。CLI は `main.c:4: Assertion …` と書く |
| 呼び出しが深すぎる | `runtime-error` | `'StackOverflow'` | `stack overflow` |
| ステップ数の上限 | `step-limit` | `null` | `Execution stopped: exceeded the maximum of N steps` |
| エンジンの誤り | `internal-error` | `null` | JavaScript の誤りの文面 |

`error.type` が `'UndefinedBehavior:'` で始まれば学習者のコードの誤り、`'Unsupported'` ならこのツールが扱えないもの（自動採点で、ツールの未対応を学習者の誤りとして数えないように分けている）。`'ja'` の `message` は、初学者向けの日本語の説明（`配列 a の範囲の外（添字 3）を読もうとしました。添字は 0 から 2 までです`）。

| 未定義動作の種類 | 起きたこと |
|---|---|
| `out-of-bounds` | 配列・`malloc` の領域・`string`・`vector` の範囲の外を読み書きした |
| `use-after-free` | `free`・`delete` した領域を使った。`vector` が領域を取り直す前に取った、要素へのポインタ・参照を使った（0.1.20 から） |
| `double-free` | 同じ領域を 2 度 `free`・`delete` した |
| `bad-free` | `malloc`・`new` で得ていない場所を解放した・`new[]` と `delete` を組み違えた |
| `uninit` | 値を入れていない場所を読んだ |
| `null` | ヌルポインタの先を読み書きした |
| `dangling` | スコープが終わった変数を指すポインタ・参照を使った。使えなくなったイテレーターを使った |
| `overflow` | 符号付き整数のあふれ・シフトの幅の誤り・範囲に入らない変換 |
| `div-zero` | 整数を 0 で割った |
| `pointer` | 別々の配列を指すポインタどうしの引き算など |
| `missing-return` | 値を返す関数が `return` せずに終わり、その値を使った |
| `data-race` | 2 つのスレッドが、`mutex` も `atomic` も使わずに同じ場所を読み書きした（0.1.18 から。本物の ThreadSanitizer と同じ所で止める） |
| `terminate` | `join` も `detach` もしない `std::thread` が壊れた（本物は `std::terminate` で異常終了する） |
| `deadlock` | どのスレッドも動けなくなった（本物は止まったまま返らない） |
| `other` | そのほか（文字列リテラルの書き換え・`printf` の書式と引数の型の違い・`memcpy` の重なり・同じスレッドが同じ `mutex` を 2 度 `lock` する・`lock` していない `unique_lock` で `wait` する・C の `pthread_join` で待ち終えたスレッドをもう一度待つ・持っていない `pthread_mutex_t` の `unlock` など） |

使い方の誤り（`source` が文字列でない、`lang` が違う）だけは `TypeError` を投げる。

### createDebugger(result)

`run` の結果を、前にも後ろにも 1 つずつたどる道具（トレースはもうできているので、戻るのも一瞬）。

| 操作 | 内容 |
|---|---|
| `stepIn()`・`stepBack()` | イベントを 1 つ進む・戻る |
| `stepOver()`・`stepOut()` | 今のノードの中を飛ばす・今の関数を出るまで進む |
| `humanStep()`・`humanStepBack()` | 「人」が読む単位（宣言・代入・条件・ループの各回・関数の呼び出しと戻り）で進む・戻る。CppVisualizer の画面のステップのボタンと同じ所で止まる。止まる所は版で変わりうる |
| `continue(breakpoints)` | `[{ line: 3 }]` のような行に当たるまで進む |
| `getCurrentEvent()` | 今のイベント（終わっていれば `null`） |
| `getVariables('local' \| 'all')` | 今の変数（名前 → 値。値は `toJSON`・`repr` で読む） |
| `getCallStack()` | 今のコールスタック |
| `getConsoleOutput()` | 今までの出力の断片 |
| `isDone()` | 最後まで進んだか |
| `cursor`・`trace` | 今の位置・トレース（読むだけ） |

```js
const result = run(`int main(void) {
    int total = 0;
    for (int i = 0; i < 3; i++) {
        total += i;
    }
    return 0;
}`);
const dbg = createDebugger(result);
for (dbg.humanStep(); !dbg.isDone(); dbg.humanStep()) {
  console.log(dbg.getCurrentEvent().loc.line, repr(dbg.getVariables('all').total));
}
// 2 0 → 3 0 → 3 0 → 4 0 → 3 0 → …（for の条件・更新・本体の各回で止まる）
```

### repr・typeName

`repr(value)` は画面と同じ C の書き方を返す。ポインタは指す先の C の式（`&a[1]`・`&n`）、名前のない箱（`malloc` の領域・文字列リテラル）の中を指すポインタは `→[0]`・`→.next`、どこも指さないポインタは C では `NULL`、C++ では `nullptr`、値を入れていない場所は `?`。C++ の `operator<<` の多重定義は呼ばない。

`typeName(value)` は値が型を持つときの型の名前（`'int [3]'`・`'struct P'`・`'int *'`・`'char'`・`'string'`・`'vector<int>'`・`'map<string, int>'`・`'Node'`）。**値だけでは型の決まらない数（`int` か `double` か、`long` か `long long` か）は `null`**（エンジンが値で区別しないため）。宣言の型は `traceToJSON` の `types` で分かる。

## トレースの形式

`trace` はイベントの配列。式や文の評価を始めるとき（`enter`）と終えたとき（`exit`）に 1 つずつ記録する。各イベントは、その時点の変数の写し（スナップショット）を持つので、どの時点にも戻れる（オムニシェント・デバッグ）。

| 欄 | 内容 |
|---|---|
| `phase` | `'enter'`（評価を始める）・`'exit'`（終える） |
| `nodeType` | ノードの種類（下の表） |
| `loc`・`end` | ソースの位置 `{ line, column }`（どちらも 1 始まり。`end` は最後の文字を含む）。`end` は式のノードだけで、文では `null` |
| `depth` | ノードの入れ子の深さ |
| `callDepth` | 関数の呼び出しの深さ |
| `callStack` | コールスタック `[{ name, loc, args, callId }]`（`callId` は呼び出しごとの通し番号。同じ関数の呼び出しを区別する） |
| `env` | 変数の写し。内側のスコープから順の、名前 → 値の配列（最後がグローバル変数） |
| `types` | `traceToJSON` だけ：`env` に出てくる変数の宣言の型（名前 → `'int'`・`'int *'`・`'int [3]'`・`'struct P'`・`'vector<int>'`）。`int` と `double` の違いはここで分かる |
| `value` | 評価の結果（`exit` のときだけ。値は `toJSON`・`repr` で読む） |
| `matchIdx` | 対になる `enter`／`exit` の位置 |
| `flow`・`flows` | スレッド（`std::thread`・C の `pthread_create`）を作ったプログラムだけ（0.1.18 から。[ADR-048](adr/ADR-048-threads.md)）：`flow` はこのイベントを動かしたスレッドの番号、`flows` はすべてのスレッド `[{ id, name, state, wait, loc }]`（`name` は `main`・`thread 1 (t)`、`state` は `'running'`・`'runnable'`・`'waiting'`・`'done'`、`wait` は待っているもの（`'join thread 1 (t)'`・`'lock m (held by main)'`・`'notify cv'`・`'get f (thread 1 (f))'`、C の `'signal cv'`・`'sleep 1 s'`・`'usleep 500 us'` など）、`loc` は止まっている行）。`env`・`callStack` は、そのとき動いているスレッドのもの |

ほかの欄（`frameEnvs`・`globalBlockVars`・最後のイベントの `leaked`）は画面の都合のもので、約束しない（`traceToJSON` は書かない。解放し忘れは結果の `leaks` で分かる）。

### 例：`int x = 1 + 2 * 3;`

```c
int main(void) {
    int x = 1 + 2 * 3;
    return 0;
}
```

は、20 個のイベントになる。

| 位置 | phase | nodeType | value |
|---|---|---|---|
| 0 | enter | Program | |
| 1 | enter | BlockStatement（`main` の本体） | |
| 2 | enter | VariableDeclaration | |
| 3 | enter | BinaryExpression（`1 + 2 * 3`） | |
| 4 | enter | Literal | |
| 5 | exit | Literal | `1` |
| 6 | enter | BinaryExpression（`2 * 3`） | |
| 7 | enter | Literal | |
| 8 | exit | Literal | `2` |
| 9 | enter | Literal | |
| 10 | exit | Literal | `3` |
| 11 | exit | BinaryExpression | `6` |
| 12 | exit | BinaryExpression | `7` |
| 13 | exit | VariableDeclaration | |
| 14 | enter | ReturnStatement | |
| 15 | enter | Literal | |
| 16 | exit | Literal | `0` |
| 17 | exit | ReturnStatement | `0` |
| 18 | exit | BlockStatement | `0` |
| 19 | exit | Program | |

### ノードの種類

意味が同じ構文には JavaScript（ESTree）の名前を流用し、C・C++ 固有の構文には新しい名前を足している（[ADR-003](adr/ADR-003-ast-and-trace.md)）。

| nodeType | C・C++ |
|---|---|
| `Program` | プログラム全体（グローバル変数・`static` の変数の初期化と `main` の呼び出し） |
| `BlockStatement` | `{ … }`（関数の本体も） |
| `VariableDeclaration` | 変数の宣言（`int x = 1;`） |
| `ExpressionStatement`・`EmptyStatement` | 式文・`;` |
| `AssignmentExpression`・`UpdateExpression` | 代入（`=`・`+=` など）・`++`／`--` |
| `Identifier`・`Literal`・`ThisExpression` | 名前・リテラル・`this` |
| `BinaryExpression`・`UnaryExpression`・`LogicalExpression` | 二項演算・単項演算（`*p`・`&x`・`-x`・`!x`）・`&&`／`\|\|` |
| `ConditionalExpression`・`CastExpression`・`SizeofExpression` | 条件演算子・キャスト・`sizeof` |
| `CallExpression`・`MemberExpression` | 関数の呼び出し・`s.x`／`p->x`／`a[i]` |
| `SequenceExpression` | `,` 演算子（`for` の更新の `i++, j--` など） |
| `IfStatement`・`SwitchStatement`・`WhileStatement`・`DoWhileStatement`・`ForStatement` | `if`・`switch`・`while`・`do while`・`for` |
| `BreakStatement`・`ContinueStatement`・`ReturnStatement` | `break`・`continue`・`return` |
| `CaseMatch` | `switch` の当てはまった `case` |
| `NewExpression`・`DeleteExpression` | C++ の `new`・`delete` |
| `ConstructExpression` | C++ の一時的なオブジェクトを作る式（`Point(1, 2)`・`string(3, 'a')`） |
| `FieldInit` | C++ のコンストラクタの初期化子の並びの 1 つ（`: val(v)`） |
| `ForOfStatement`・`RangeCheck`・`LoopBinding` | C++ の範囲 `for`（`for (int x : v)`）・各回の前の「次の要素があるか」・各回のループ変数への代入 |
| `LambdaExpression` | C++ のラムダ式 |
| `TryStatement`・`ThrowStatement`・`CatchBinding` | C++ の `try`・`throw`・`catch` で例外を捕まえたところ |

## 値の JSON の形

トレースの値はエンジンの内部の表現のままで、それは約束しない。`toJSON`・`traceToJSON` で、次の形にして読む（この形は約束する）。`toJSON` は利用者のコードを呼ばない。

| C・C++ | JSON |
|---|---|
| `short`・`int`・`unsigned int`・`enum` の値 | 数（`3`） |
| 8 バイトの整数（`long`・`long long`・`unsigned long`・`size_t`） | `{"type": "int64", "value": "9223372036854775807"}`（いつもこの形。符号なしの型は 0 以上の 10 進） |
| `float`・`double` | 数（`0.5`）。`NaN`・`Infinity`・`-Infinity` は `{"type": "double", "value": "NaN"}` |
| `char`（3 種） | `{"type": "char", "code": 97, "value": "a"}`（`value` は表示できる ASCII のときだけ。`'\n'` は `{"type": "char", "code": 10}`） |
| `bool`（`_Bool`） | 真偽値 |
| ヌルポインタ（`NULL`・`nullptr`） | `null` |
| 値を入れていない場所（未初期化） | `{"type": "uninit"}` |
| 配列（箱） | `{"type": "array", "elemType": "int", "id": 1, "region": "stack", "address": "0x7ffc…", "items": [...]}`（2 次元は配列の配列。中の配列は `id` を持たない） |
| 構造体・クラスのオブジェクト（箱） | `{"type": "struct", "class": "P", "id": 2, "region": "stack", "address": "…", "attrs": {"x": 1, "c": …}}`（`class` は C の `struct` のタグ・`typedef` の名前、C++ のクラスの名前。派生クラスは実際のクラスで、`attrs` は基底クラスのフィールドが先） |
| `malloc`・`new` の領域（箱） | 上の形に `"region": "heap"`・`"alloc": "malloc"`（`"new"`・`"new[]"`）。解放したら `"freed": true` |
| 文字列リテラル（箱） | `char` の配列で `"region": "rodata"` |
| ポインタ | `{"type": "pointer", "to": "int", "target": 箱, "offset": 4, "path": "[1]", "address": "0x7ffc…"}`。`target` は指す箱、`offset` は箱の始めからのバイト数、`path` は箱の中の位置の C の書き方（`"[1]"`・`".next"`・`"[1][0]"`。箱の外を指すときは `null`） |
| 変数を指すポインタ（`&x`） | `{"type": "pointer", "to": "int", "variable": "x", "frame": 1, "address": "…"}`（`frame` はその変数のある呼び出しの `callId`。グローバル変数は `null`） |
| 可変長引数（C は 0.1.2、C++ は 0.1.3 から。[ADR-031](adr/ADR-031-variadic-functions.md)・[ADR-032](adr/ADR-032-cpp-variadic-functions.md)） | 可変長引数の関数のフレームに、変数 `...`（渡された値の並び。`{"type": "array", "elemType": "...", "items": [10, 20]}`。要素の型は `types` の `"..."` に `"int, double"` の形）がある。`va_list` の値は、その次に読む要素を指すポインタ（`"to": "..."`。`typeName` は `'va_list'`、`repr` は `'&...[1]'`）。`va_start` の前と `va_end` の後は `{"type": "uninit"}` |
| 参照（C++ の `int &r = x`） | ポインタと同じ形で `"type": "reference"` |
| 関数へのポインタ・呼び出す関数 | `{"type": "function", "name": "add"}`（`printf` などの組み込みの関数も名前だけ） |
| `std::string` | `{"type": "string", "value": "hi"}` |
| `std::vector`（箱） | `{"type": "list", "class": "vector<int>", "id": 3, "region": "stack", "address": "…", "items": [...]}` |
| `queue`・`stack`・`priority_queue`・`set`（箱。0.1.5 から） | `vector` と同じ形（`{"type": "list", "class": "priority_queue<int>", …, "items": [...]}`）。`items` の並びは画面と同じ（`queue` は先頭から、`stack` は下から、`priority_queue` はヒープの配列の順、`set` は比べ方の順。[ADR-034](adr/ADR-034-queue-stack-set.md)） |
| `std::map`（箱） | `{"type": "map", "class": "map<string, int>", "id": 4, …, "entries": [[key, value], ...]}`（キーの順） |
| イテレーター（`v.begin()`・`m.find(k)` の値。0.1.9 から） | `{"type": "iterator", "class": "vector<int>::iterator", "target": 箱, "index": 0}`。`target` は指すコンテナ（`vector`・`map`・`set` は箱、`string` は `{"type": "string", …}`）、`index` は何番目の要素か（`end()` は要素の数、指していた要素を `erase` で消した `map`・`set` のイテレーターは `null` で `"erased": true`）。使えなくなったイテレーターは `index` が `null` で `"invalid": true`、`repr` は `(invalid)`（0.1.20 から。`vector` の要素を指す古いポインタ・参照も `"invalid": true` で `path` が `null`。[ADR-050](adr/ADR-050-stale-vector-pointers.md)）。`class` はいつも `::iterator`（値からは `const_iterator` と区別できない。宣言の型はイベントの `types`）。`repr` は画面と同じ `→v[1]`・`→m["b"]`・`→s{4}`・`v.end()` |
| ラムダ式 | `{"type": "lambda", "name": "lambda#1"}` |
| `std::thread`・`mutex`・`lock_guard`・`unique_lock`（0.1.18 から。[ADR-048](adr/ADR-048-threads.md)） | `{"type": "thread", "state": "thread 1"}`（動いているスレッドの番号。`join`・`detach` したあとと、関数を渡さずに作ったものは `"joined"`・`"detached"`・`"no thread"`）・`{"type": "mutex", "owner": "thread 1 (t)"}`（持っていなければ `null`）・`{"type": "lock", "mutex": ポインタ, "owns": true}`（`scoped_lock lk(a, b);` は 2 つ目からの mutex を `"more": [ポインタ]` に）・`{"type": "condition_variable", "state": "waiting: thread 1 (c)"}`（待つスレッドがなければ `"no waiters"`）・`{"type": "future", "state": "ready"}`（ほかに `"waiting (thread 1)"`・`"deferred"`・`"ready (exception)"`・`"no state"`）・`{"type": "promise", "state": "not set"}`（`"set"`・`"no state"`）。`atomic<int>` は中の型の値、`chrono::milliseconds` などの時間は `int64`。C の `pthread_t`・`pthread_mutex_t`・`pthread_cond_t` は、`thread`・`mutex`・`condition_variable` と同じ形（`pthread_t` は値を入れる前は `{"type": "uninit"}`、大域の変数は `"no thread"`）。`_Atomic int`・`atomic_int` は中の型の値。`(void *)(intptr_t)7` のように数から作ったポインタは `{"type": "pointer", "to": "void", "target": null, "address": "0x7"}` |
| 例外のオブジェクト | `{"type": "exception", "class": "std::out_of_range", "message": "…"}` |
| `cout`・`cin`・`endl` | `{"type": "stream", "name": "cout"}`・`{"type": "manipulator", "name": "endl"}`（`setw(5)`・`fixed` などの操作子も同じ形。0.1.21 から） |
| `stringstream`・`ostringstream`・`istringstream`（0.1.21 から。[ADR-052](adr/ADR-052-iomanip-sstream.md)） | `{"type": "stringstream", "name": "stringstream", "text": "12 34 56", "pos": 2, "eof": false, "fail": false}`。`text` は中身の文字列、`pos` は次に読む位置（書くだけの `ostringstream` は `null`）。`repr` は `"12▸ 34 56"`（最後まで読むと `"12 34 56▸" (eof, fail)`） |

- **箱の `id` はエンジンの箱の番号で、実行を通して同じ**（イベントをまたいで、同じ `malloc` の領域を追える）。箱にはいつも `id` を付け、同じイベント（`toJSON` では同じ呼び出し）の中で 2 度目からは `{"type": "ref", "id": n}` と書く。箱の欄 `freed`（解放した）・`dead`（スコープが終わった）は `true` のときだけ書く。`address` は見せかけのアドレス（本物とは違うが、実行のたびに同じ）
- **`int` と `double` は値では区別しない**（`3` は `int` の 3 にも `double` の 3.0 にもなる）。宣言の型は `types`・配列の `elemType` で分かる。式の値（`value`）には型を付けない
- `break`・`continue` の文のイベントには `value` を書かない

`traceToJSON(trace, { env: false })` は各イベントの `env` と `types` を省く。`env` を含めると、イベントの数 × 変数の量だけ大きくなる（10 万イベントなら数百 MB になりうる）。

## Known Limitations

次の例は、本物の gcc（`-std=c17`）・g++（`-std=gnu++17`）では通るが、このインタープリターでは扱えない（`tests/library.test.js` が、ここの例が本当に扱えないことを確かめる。扱えるようにしたら、この表から外す）。例は `main` の中に書くもの（`#include`・宣言で始まるものは `main` の前、`main` を含むものはプログラム全体）。

### 構文・ヘッダー

| 例 | 言語 | もの | 結果 |
|---|---|---|---|
| `void *p = &&end;\n    end: ;` | C・C++ | ラベルのアドレス `&&名前`・`goto *p;`（GNU の拡張。`goto` とラベルは 0.1.19 から使える。[ADR-049](adr/ADR-049-goto.md)） | Unsupported |
| `union U { int i; float f; };` | C・C++ | `union` | Unsupported |
| `int n = 3;\n    int a[n];` | C・C++ | 可変長配列 | Unsupported |
| `struct S { int f : 3; };` | C・C++ | ビットフィールド | Unsupported |
| `long double x = 1.0L;` | C・C++ | `long double` | Unsupported |
| `#include <inttypes.h>` | C | ヘッダー：C17 の 29 個のうち `stdio.h`・`stdlib.h`・`string.h`・`math.h`・`ctype.h`・`time.h`・`limits.h`・`stddef.h`・`stdbool.h`・`stdarg.h`・`stdint.h`・`stdatomic.h`・`assert.h` の 13 個だけ（`stdarg.h` は 0.1.2 から、`stdint.h` は 0.1.12 から、`stdatomic.h` は0.1.18 から、`assert.h` は0.1.21 から（[ADR-051](adr/ADR-051-assert.md)。C++ は `<cassert>` も）。0.1.1 までは 9 個）。C17 の外では、`pthread.h` と `unistd.h`（`sleep`・`usleep`）が0.1.18 から | Unsupported |
| `struct A { int f(int n, ...) { return n; } };` | C++ | メンバー関数・ラムダ式・関数テンプレートに `...` を書くこと。`string` などのオブジェクトを `...` に渡すこと。可変長引数の関数と同じ名前の関数を並べること（[ADR-032](adr/ADR-032-cpp-variadic-functions.md)）。ふつうの関数の `...` は、C は 0.1.2、C++ は 0.1.3 から書ける（0.1.2 までは C++ の `...` の関数と `<cstdarg>` は Unsupported、0.1.0 では「引数の数が合いません」と言った） | Unsupported |
| `#include <stdarg.h>\nvoid f(const char *s, ...) {\n    va_list ap;\n    va_start(ap, s);\n    vprintf(s, ap);\n    va_end(ap);\n}` | C | `va_list` を受け取る関数（`vprintf` などの標準の関数・自分で書く関数）。`va_list` をローカル変数のほかに使うこと・構造体を `...` に渡すこと（ADR-031） | Unsupported |
| `int x = 1;\n    char *c = (char *)&x;\n    return *c;` | C | 型の違うポインタを通した読み書き（`char *` で `int` を読む） | 実行時に Unsupported |
| `int x = 1;\n    long n = (long)&x;` | C | ポインタと整数の変換 | 実行時に Unsupported |
| `FILE *fp = fopen("a.txt", "r");` | C | ファイルの読み書き（0.1.0 では `FILE` が「宣言されていません」と言った） | Unsupported |
| `char s[] = "a,b";\n    char *t = strtok(s, ",");` | C | 使える関数の一覧にない標準の関数（`strtok`・`sscanf`・`strtol` など。下の「標準ライブラリの数え上げ」） | Unsupported |
| `#include <ctype.h>\nint main(void) { return isblank(32); }` | C | 使える関数の一覧にない標準の関数（下の「標準ライブラリの数え上げ」。0.1.0 では `isblank` などが「宣言されていません」と言った） | Unsupported |
| `#include <math.h>\nint main(void) { return (int)sinf(1.0f); }` | C | 同じ：`math.h` の `float`・`long double` 版（`sinf`・`sqrtf` など）・`acosh`・`erf` など | Unsupported |
| `#include <list>` | C++ | ヘッダー：`<list>`・`<array>`・`<fstream>`・`<random>`・`<tuple>`・`<bitset>` など（台帳 XR-049）。使えるのは `<iostream>`・`<string>`・`<vector>`・`<map>`・`<algorithm>`・`<utility>`・`<stdexcept>`・`<exception>`・`<queue>`・`<stack>`・`<set>`・`<functional>`（この 4 つは 0.1.5 から）・`<iterator>`（0.1.9 から）・`<unordered_map>`・`<unordered_set>`（この 2 つは 0.1.11 から。[ADR-040](adr/ADR-040-unordered-containers.md)）・`<deque>`（0.1.14 から。[ADR-043](adr/ADR-043-deque.md)）・`<numeric>`（0.1.16 から。[ADR-045](adr/ADR-045-algorithms-with-functions.md)）・`<memory>`（0.1.17 から。[ADR-046](adr/ADR-046-smart-pointers.md)）・`<iomanip>`・`<sstream>`（0.1.21 から。[ADR-052](adr/ADR-052-iomanip-sstream.md)） と C のヘッダーの C++ の名前（`<cstdio>` など。`<cstdint>` は 0.1.12 から） | Unsupported |
| `#include <iostream>\n#include <sstream>\nint main() { std::istringstream in("a,b"); in.ignore(2); return 0; }` | C++ | `<iomanip>`・`<sstream>` のうち、まだないもの：ストリームのメンバー関数 `ignore`・`get`・`peek`・`setf`・`seekg` など、`ios::fixed`・`ios::app` などの印、操作子 `quoted`・`setbase`・`ws`・`hexfloat`、入力に書く操作子（`cin >> hex`）、`stringstream` のフィールド・`vector` の要素・値で返す関数。使えるのは、操作子 `setw`・`setfill`・`setprecision`・`fixed`・`scientific`・`defaultfloat`・`left`・`right`・`internal`・`hex`・`dec`・`oct`・`boolalpha`・`showpoint`・`showpos`・`showbase`・`uppercase`（と `no…`）・`flush`、メンバー関数 `precision`・`width`・`fill`・`str`・`eof`・`fail`・`good`・`clear`、`<<`・`>>`・`getline`（区切りの文字も）。0.1.21 から（[ADR-052](adr/ADR-052-iomanip-sstream.md)。0.1.20 まではヘッダーごと `Unsupported`） | Unsupported |
| `set<int> s = {1, 2};\n    auto r = s.equal_range(1);` | C++ | `set` の `equal_range`・`rbegin`・`insert` の戻り値・`swap`。`queue`・`stack`・`priority_queue`・`set` は 0.1.5 から使える（[ADR-034](adr/ADR-034-queue-stack-set.md)。0.1.4 までは `Unsupported`）。`find`・`begin`・`end`・`lower_bound`・`upper_bound`・`erase(it)` は0.1.9 から（[ADR-038](adr/ADR-038-iterators.md)） | Unsupported |
| `bool desc(int a, int b) { return a > b; }\nint main() { priority_queue<int, vector<int>, bool (*)(int, int)> pq(desc); return 0; }` | C++ | `priority_queue`・`set` の比べ方に、関数へのポインタ・フィールドのある比べ方の型を使うことと、比べ方のオブジェクトを渡して作ること（`operator<` を書いた構造体の要素と、`operator()` を書いた比べ方の型は使える。[ADR-036](adr/ADR-036-user-comparators.md)。0.1.6 までは `Unsupported`。ラムダ式の比べ方 `decltype(cmp)` を `pq(cmp)` で作ることは 0.1.8 から使える。[ADR-037](adr/ADR-037-lambda-comparators.md)） | Unsupported |
| `map<int, int, greater<int>> m;` | C++ | 比べ方の型を書いた `map<K, V, Cmp>`（`greater<K>` も。0.1.14 までは `wrong number of template arguments` の誤った `CompileError`）。`map` のキーは数・文字列・`pair`・`operator<` を書いた構造体が使える（`pair`・構造体のキーは 0.1.15 から。[ADR-044](adr/ADR-044-map-struct-keys.md)） | Unsupported |
| `unordered_set<int> s = {1, 2};\n    auto b = s.bucket(1);` | C++ | `unordered_map`・`unordered_set` の `bucket`・`bucket_size`・`max_load_factor`、`unordered_map` の `insert`・`emplace`（`map` と同じ）、自分で書いたハッシュの型（3 つ目の型引数）、`unordered_multimap`・`unordered_multiset`。`unordered_map`・`unordered_set` は 0.1.11 から使える（[ADR-040](adr/ADR-040-unordered-containers.md)。0.1.10 までは `Unsupported`） | Unsupported |
| `#include <shared_mutex>` | C++ | `shared_mutex`・`recursive_mutex`・`wait_for`・`shared_future`・`packaged_task`・`promise` の `set_exception`・`try_to_lock`、メンバー関数を渡す `thread`・`atomic<double>`（`<thread>`・`<mutex>`・`<atomic>`・`<chrono>`・`<condition_variable>`・`<future>`・`<system_error>` は0.1.18 から使える。[ADR-048](adr/ADR-048-threads.md)） | Unsupported |
| `pair<int, int> p(1, 2), q(3, 4);\n    p.swap(q);` | C++ | `pair` のメンバー関数 `swap`・`get<0>(p)`・`tuple`・`< >` を書かない `pair p(1, 2);`（[ADR-033](adr/ADR-033-pair.md)。`pair`・`make_pair` は 0.1.4 から使える。0.1.3 までは `pair` を単独で使うと `Unsupported`） | Unsupported |
| `struct P { int x; int y; };\nP p = {1, 2};\nauto [a, b] = p;\nint main() { return a; }` | C++ | 関数の外・`static` の構造化束縛の宣言と、`auto [a, b](p);`・`auto [a, b]{p};`（関数の中の `auto [a, b] = p;`・`auto &[a, b] = p;` は使える。[ADR-035](adr/ADR-035-structured-binding-declarations.md)。0.1.5 までは関数の中でも `Unsupported`。範囲 `for` は [ADR-029](adr/ADR-029-structured-bindings.md)。0.1.0 では範囲 `for` でもエンジンの誤りで落ちる） | Unsupported |
| `struct Bag { int d[2]; };\nint *begin(Bag &b) { return b.d; }\nint *end(Bag &b) { return b.d + 2; }\nint main() { Bag b{}; for (int x : b) { } return 0; }` | C++ | ふつうの関数の `begin(r)`・`end(r)` で回す範囲 `for`（メンバー関数の `begin()`・`end()` を書いたクラスは0.1.10 から回せる。[ADR-039](adr/ADR-039-user-iterable.md)） | Unsupported |
| `struct A { enum Color { RED, GREEN }; };\nint main() { return 0; }` | C++ | クラスの中の `enum`（クラスの中のクラス・`using`・`typedef` は0.1.10 から書ける。[ADR-039](adr/ADR-039-user-iterable.md)） | Unsupported |
| `vector<int> v = {3, 1};\n    auto it = v.rbegin();` | C++ | 逆向きのイテレーター（`rbegin`・`rend`・`reverse_iterator`）・範囲や `{ … }` を入れる `insert`。`vector`・`string`・`map`・`set` のイテレーターを変数に入れることは0.1.9 から（[ADR-038](adr/ADR-038-iterators.md)。0.1.8 までは `Unsupported`、0.1.0 では `auto` で書くと型の誤りと言った）。`string` のイテレーターは、文字を足したあとに使えなくなることを見つけない | Unsupported |
| `#include <stdexcept>\nint main() { std::out_of_range e("bad"); return 0; }` | C++ | 例外のクラスのオブジェクトを変数として作ること（`throw out_of_range("…")`・`catch` は使える。0.1.0 では型の誤りと言った） | Unsupported |
| `vector<int> v;\n    v.shrink_to_fit();` | C++ | `vector`・`string`・`map` のまだないメンバー関数（下の「標準ライブラリの数え上げ」。`emplace_back` は 0.1.4 から、`reserve`・`capacity`・`erase`・`insert`・`begin`・`end` などは0.1.9 から使える） | Unsupported |
| `#include <algorithm>\n#include <vector>\nint main() { std::vector<int> v = {2, 1}; std::stable_sort(v.begin(), v.end()); return v[0]; }` | C++ | `<algorithm>`・`<numeric>` の関数のうち、`sort`・`reverse`・`max`・`min`・`swap`、0.1.9 からの `find`・`count`・`max_element`・`min_element`・`lower_bound`・`upper_bound`・`binary_search`（[ADR-038](adr/ADR-038-iterators.md)）、0.1.16 からの `find_if`・`find_if_not`・`count_if`・`all_of`・`any_of`・`none_of`・`for_each`・`transform`・`remove_if`・`fill`・`copy`・`remove`・`unique`・`accumulate`・`iota`・`gcd`・`lcm`（[ADR-045](adr/ADR-045-algorithms-with-functions.md)）のほか（`stable_sort`・`next_permutation`・`copy_if` など）。比べ方の関数を渡す `max_element(…, cmp)`・2 つの範囲の `transform`・`back_inserter` もまだ（0.1.0 では `find` などが「宣言されていません」と言った。0.1.8 までは `std::find_if` を「`std` にない」と言った） | Unsupported |
| `int x = 0;\n    auto f = [x]() mutable { return ++x; };` | C++ | `mutable` のラムダ式 | Unsupported |
| `struct A { int a; };\nstruct B { int b; };\nstruct D : A, B { };` | C++ | 多重継承 | Unsupported |
| `template <typename... T> void f(T... xs) { }` | C++ | 可変個のテンプレート引数（0.1.0 では「型でないテンプレートの引数」と言った） | Unsupported |

ほかに、`argc`・`argv`、自作のヘッダー・複数のファイル、`static_assert`、ファイルの読み書き（`fstream` も）、`union` を使ったバイトの読み替え、`memset` で 0 以外のバイトを `int` などに入れることもない。使える範囲の全体は [README](../README.md) と同じ。

### 標準ライブラリの数え上げ

本物の gcc・g++・gdb から標準ライブラリの名前を取り出し、このインタープリターに 1 つずつ渡して、返る文面で振り分けた（`tests/tools/library-limits.mjs`。結果は [tests/library-limits.json](../tests/library-limits.json)。gcc 14.2.0）。

| 対象 | 本物から取る方法 | 使える | 「まだ対応していません」と言う | 「宣言されていません」と言う（文面がずれている） |
|---|---|---|---|---|
| C の標準ヘッダー（C17 の 29 個） | — | 13（0.1.20 までは 12。`assert.h` を足した。0.1.17 までは 11。`stdatomic.h` を足した。0.1.11 までは 10。`stdint.h` を足した。0.1.1 までは 9） | 16 | — |
| 使えるヘッダーの関数 | `gcc -std=c17 -aux-info` | 67 | 229 | 0（0.1.0 では 171） |
| `string`・`vector`・`map` のメンバー関数 | `gdb` の `ptype`（と、テンプレートのメンバー `emplace_back` などを手で足したもの） | 48（0.1.8 までは 31。`begin`・`end`・`find`・`erase`・`insert`・`reserve` などを足した。0.1.3 までは 30） | 48 | 0 |
| `<algorithm>`・`<numeric>`・`<string>`・`<utility>` の関数（教材で使うもの 36 個を手で写し、g++ で確かめた） | — | 32（0.1.16 までは 31。`move` を足した。0.1.15 までは 17。`find_if`・`accumulate` などを足した。0.1.8 までは 10。0.1.3 までは 9） | 4 | 0（0.1.0 では 22） |

本物にある関数の名前（C は gcc から取り出した名前、C++ は主な関数。`src/engine/std-names.js`）は、呼ぶと「まだ対応していません」と言う（0.1.1 から。[ADR-030](adr/ADR-030-engine-gaps.md)）。0.1.0 では、本物では使える名前を「宣言されていません」と言っていた。

### 実行

| 事柄 | 内容 |
|---|---|
| 評価の順序 | 順序の決まっていないもの（`f() + g()`・関数の引数）は左から評価する（本物の gcc は引数を右から評価する。[ADR-003](adr/ADR-003-ast-and-trace.md)）。順序の決まっていない書き換え（`i = i++ + 1`）は、静的な検査で見つかる形だけコンパイルエラーにする |
| 型の大きさ | x86-64 の Linux の gcc と同じ（`int` 4・`long` 8・ポインタ 8 バイト。構造体のパディングも同じ） |
| アドレス | 見せかけのアドレス（`%p` の値は本物と違う。実行のたびに同じ） |
| 決まる値 | `rand()` は glibc と同じ列（種が同じなら本物と同じ）。`time()` は決まった値 |
| 呼び出しの深さ | 深い再帰も動くが、共通コアの上限を超えると `StackOverflow`（本物はもっと深くまで動くことがある） |
| 実行の長さ | `maxSteps`（既定 100,000 イベント）で止まる。トレースはすべてメモリに持つので、大きくすると多くのメモリを使う |
| 出力 | 標準出力のバイトを UTF-8 として読む（UTF-8 でないバイトは置き換え文字になる）。`cerr` の出力は `output` に入らない |
| 実行の並行 | 実行は同期的に最後まで行う（`run` は返るまで止まる）。長い実行で画面を止めたくないときは、Web Worker の中で呼ぶ |

## 版と変更の記録

版は `0.MINOR.PATCH`。CppVisualizer の画面の公開とは別に数え、C と C++ で同じ版にする（エンジンが 1 つなので）。

- **MINOR**：約束した API・トレースの欄・値の JSON の形を、前と合わない形に変えたとき
- **PATCH**：形は同じで、同じプログラムのトレースの中身（止まる所・エラーの文面・新しく扱える構文）が変わるとき（共通コアを新しくしたときを含む）

古い版は直さない（バグを直したら新しい PATCH を出す）。版を固定した URL の中身は変わらない。

### 変更の記録

| 版 | 日付 | 内容 |
|---|---|---|
| 0.1.24 | 2026-12-31 | 本物では動くのに違う答えになる・止まる書き方を直した（[ADR-054](adr/ADR-054-unseen-mismatches-2.md)）。C++ の `b ? 'a' : 'b'` は文字のまま、C の `pow(1, 無限大)` は 1。C の `~変数`・`#define TRUE`・内側の波かっこの省略・`asin` など数学関数 12 個、C++ の `vector<std::string> v{…}`・参照の引数の既定値・テンプレートの `operator<<`・ブロックの中の `using namespace std;`・名前のない引数・`enum` の名前の型が動く。関数の中の関数・`#ifdef` のせいの構文エラー・`auto v = {1, 2, 3}` などは `… is not supported yet` と知らせる |
| 0.1.23 | 2026-12-30 | まだ対応していない名前と構文を、書き間違いのように知らせない（[ADR-053](adr/ADR-053-unsupported-names.md)）。標準ライブラリの名前は `'clock_t' exists in C, but it is not supported yet`、文・宣言・型に展開するマクロ、`enum class`・`static_assert` などの構文も `error.type` が `'Unsupported'`（前は `CompileError`・`SyntaxError`）。標準の関数・メンバー関数の文面も `… exists in C++, but it is not supported yet` に変えた。逆に、つづりの誤り（`vectr<int>`・`v.psuh_back(1)`・`#include <iostrem>`）は `Unsupported` でなくなった。`using I = int;`・`constexpr`・`const int N = 5; int a[N];`（C++）・`0b101`・`1'000'000`・`0x1.8p3`・`time_t` が使える |
| 0.1.22 | 2026-12-30 | `std::thread`・`std::async` に、関数へのポインタの変数（`thread t(fp, 5);`）と `&関数`（`thread u(&f, 7);`）を渡せる（0.1.18〜0.1.21 は `internal-error`） |
| 0.1.21 | 2026-12-29 | `assert`（C の `<assert.h>`、C++ の `<cassert>`）が使える（[ADR-051](adr/ADR-051-assert.md)。0.1.20 までは `Unsupported`）。成り立たないと `error.type` が `'AssertionFailed'` で止まる。`#define NDEBUG` をヘッダーの前に書くと、条件を評価しない。`<iomanip>`・`<sstream>` が使える（[ADR-052](adr/ADR-052-iomanip-sstream.md)。0.1.20 までは `Unsupported`）：書式の操作子（`setw` は次の 1 つだけ、ほかは効き続ける）、`stringstream`・`ostringstream`・`istringstream`、区切りの文字を渡す `getline`、`cin.eof()`・`fail()`・`clear()`、`cin >> bool`、`!cin`。値の JSON に `"type": "stringstream"`。本物では動くのに止めていた書き方を直した（台帳 XR-070）：C の `typedef int bool;`（`<stdbool.h>` を読み込まないときの `bool`・`true`・`false` はふつうの名前。読み込まずに `bool b;` と書くと、gcc と同じ `unknown type name 'bool'`）、型と同じ名前の変数（`node node = &s;`）、終端の `\0` のない配列の `printf("%.*s", n, p)`・`strncpy`・`strncmp`（n 文字までしか読まない）、添字の引数が多い `printf`、C++ の `vector<int> v{1, 2, 3};`、`unsigned(3)`・`long(x)`、`i < int(v.size())`、まだ値のない配列を回す `for (auto &c : a) c = 1;`、自分で書いた `operator<<(ostream &, const vector<int> &)` |
| 0.1.20 | 2026-12-27 | `find`・`count`・`lower_bound`・`upper_bound`・`binary_search` に要素と比べられない値を渡したときの英語の文面を g++ と同じにした（`no match for 'operator==' (operand types are 'std::__cxx11::basic_string<char>' and 'const int')` のようにライブラリの中の型の書き方で、値に `const` が付き、`upper_bound`・`binary_search` は値が左。0.1.19 までは `'std::string' and 'int'`）。`vector` が領域を取り直す前に取った、要素へのポインタ・参照を使うと `UndefinedBehavior:use-after-free` で止まる（0.1.19 までは、いまの要素を読み書きしていた）。使えなくなったイテレーター・ポインタ・参照の値は `"invalid": true`、`repr` は `(invalid)`（消した要素を指す `map`・`set` のイテレーターは 0.1.19 まで `m.?`）。`swap` をまたいだ要素へのポインタ・参照は `Unsupported`（[ADR-050](adr/ADR-050-stale-vector-pointers.md)） |
| 0.1.19 | 2026-12-15 | ラベルと `goto` が使える（[ADR-049](adr/ADR-049-goto.md)。0.1.18 までは `Unsupported`）。飛べるのは、`goto` を含むブロックか、その外側のブロックのラベル（外からループの本体などの中へ飛ぶのは `Unsupported`）。C は、前へ飛んで飛び越えた宣言の変数を値のない状態で作り、C++ は、初期化を飛び越える `goto` を g++ と同じ `jump to label` の `CompileError` にする。後ろへ飛ぶと、C++ はラベルより後に作ったオブジェクトのデストラクタを呼ぶ。定めていないラベル・同じ名前のラベルは gcc と同じ `CompileError`、使わないラベルは gcc と同じ注意。ラベルのアドレス `&&名前`・`goto *p;`（GNU の拡張）は `Unsupported`。`goto` の文のイベントは値を書かない |
| 0.1.18 | 2026-12-14 | スレッド `std::thread`（`join`・`joinable`・`detach`・`vector<thread>`）・`this_thread::sleep_for`（`<chrono>` の時間と `100ms`）・`mutex`（`lock`・`unlock`・`try_lock`・`lock_guard`・`unique_lock`）・`atomic<int>` などが使える（[ADR-048](adr/ADR-048-threads.md)。0.1.17 までは `Unsupported`）。スレッドは止まる所（`join`・`sleep_for`・取れない `mutex`・スレッドの終わり）でだけ、作った順に切り替わる（いつも同じ順）。`sleep_for` は仮の時計で、本当には待たない。スレッドを作ったプログラムのトレースのイベントに `flow`・`flows` が付く。データ競合は `UndefinedBehavior:data-race`（本物の ThreadSanitizer と同じ所）、`join` も `detach` もしない `thread` が壊れるのは `UndefinedBehavior:terminate`、デッドロックは `UndefinedBehavior:deadlock`。`main` が終わると、`detach` したスレッドは途中でも終わる（注意を出す）。値の JSON に `thread`・`mutex`・`lock` を足した。スレッドの段階 2（ADR-048 の追記）：`condition_variable`（`wait`・`notify_one`・`notify_all`。待ち始めた順に起きる）・`std::async`・`future`・`promise`・`scoped_lock`・`std::lock`・`defer_lock`・`thread` と `future` の `std::move` が使える（値の JSON に `condition_variable`・`future`・`promise` を足した）。`join` できないスレッドの `join`・`unique_lock` の二重の `lock` は、捕まえられない誤りでなく、本物と同じく `std::system_error` を投げる（捕まえなければ `error.type` は `std::system_error`。段階 1 の作りでは `UndefinedBehavior:other`）。`future`・`promise` の誤りは `std::future_error`。受け取らない `async(f);` には g++ と同じ注意（`-Wunused-result`）を出す。`sort` の比べ方に引数の数が合わない関数・`void` を返す関数・ポインタを受け取る関数を渡したときの英語の文面を g++ と同じにした（`too few arguments to function` など）。g++ の文面の関数へのポインタの型を `int (*)(int, int)` と書く（0.1.17 までは空白が 2 つ）。`set`・`map` の `operator<` の中で値を入れていないメンバーを読んだときの説明の名前を、`b.y`（入れようとした変数）・`m[0].first.y`（入っている要素）にした（0.1.17 までは `[0].y`）。スレッドの段階 3（ADR-048 の追記）：C の `<pthread.h>`（`pthread_create`・`pthread_join`・`pthread_detach`・`pthread_exit`、`pthread_mutex_t` の `lock`・`unlock`・`trylock`、`pthread_cond_t` の `wait`・`signal`・`broadcast`。属性は `NULL` だけ）・`<unistd.h>` の `sleep`・`usleep`（`usleep` は `#define _DEFAULT_SOURCE` を書いたときだけ。書かなければ gcc と同じ `implicit declaration of function 'usleep'`）・`<stdatomic.h>`（`atomic_int`・`_Atomic int`・`atomic_load`・`atomic_store`・`atomic_fetch_add` など）が使える。数を 8 バイトの整数からポインタに変える `(void *)(intptr_t)1` と、その逆が使える（0.1.17 までは `Unsupported`。指す先を使うと `UndefinedBehavior:other`）。待ち終えたスレッドや `detach` したスレッドをもう一度待つ・持っていない mutex の `unlock`・鍵のかかった mutex や待つスレッドのいる条件変数の `destroy`・初期化していない mutex を使うのは `UndefinedBehavior:other`（本物はエラーの番号を返すことがある）。自分の持つ mutex の `pthread_mutex_trylock` は、POSIX と同じく `16`（`EBUSY`）を返す。`main` が終わったとき、待っていないスレッドがあれば注意を出す |
| 0.1.17 | 2026-12-14 | スマートポインタ `unique_ptr`・`shared_ptr`・`weak_ptr`（`<memory>`。`make_unique`・`make_shared`・`get`・`reset`・`release`・`use_count`・`lock`・`expired`）と `std::move` が使える（[ADR-046](adr/ADR-046-smart-pointers.md)。0.1.16 までは `Unsupported`）。値はふつうのポインタ（`{"type": "pointer"}` の形）で、指す HEAP の箱の `label` に `make_unique`・`make_shared` と `(use_count N)` が付く。自動の解放（スコープの終わり・代入・`reset`・`vector` の要素・クラスのフィールド）は本物と同じ時点・同じ順で、デストラクタの呼び出しもトレースに現れる。空のスマートポインタの参照・同じポインタを 2 つに持たせる・スマートポインタが持つ領域の `delete` などは `UndefinedBehavior`、`unique_ptr` を写すなどは g++ と同じ文面の `CompileError`。`shared_ptr` の循環は解放し忘れとして知らせる。`unique_ptr<T[]>`・デリーター・`swap`・`map` などの要素のスマートポインタ・クラスのオブジェクトの `move` は `Unsupported`。`string`・`vector` などを指すポインタの `p->size()` と `new string("ab")` を、誤った `CompileError` にしなくなった。デストラクタを書いたクラスを `vector`・`deque`・`queue`・`stack` に入れると、要素のデストラクタを本物と同じ時点・同じ順に呼ぶ（[ADR-047](adr/ADR-047-container-element-destructors.md)。0.1.16 までは呼ばなかった）。`vector<C> v(n)`・`v.resize(n)` は要素ごとに引数のないコンストラクタを呼び（0.1.16 までは呼ばなかった）、`for (C x : v)` の `x` は回ごとに壊す。デストラクタを書いたクラスを `map` の値にするのは `Unsupported` |
| 0.1.16 | 2026-12-14 | 関数を渡すアルゴリズム `find_if`・`find_if_not`・`count_if`・`all_of`・`any_of`・`none_of`・`for_each`・`transform`・`remove_if` と、`fill`・`copy`・`remove`・`unique`、`<numeric>` の `accumulate`・`iota`・`gcd`・`lcm` が使える（[ADR-045](adr/ADR-045-algorithms-with-functions.md)。0.1.15 までは `Unsupported`）。渡したラムダ式・関数・関数オブジェクトは libstdc++ と同じ順・同じ回数に呼ぶ（トレースにも同じ呼び出しが現れる）。`remove`・`remove_if`・`unique` で動かした元の `string` は空になる（本物と同じ）。`accumulate` は最初の値の型で足す。重なる範囲の `copy`・`lcm` のあふれなどは `UndefinedBehavior`。名前の前の `::`（`::toupper`）を、誤った `SyntaxError` でなく `Unsupported` にした |
| 0.1.15 | 2026-12-14 | `map` のキーに `pair` と、`operator<` を書いた構造体が使える（[ADR-044](adr/ADR-044-map-struct-keys.md)。0.1.14 までは `Unsupported`）。`pair` は `first`、等しければ `second` の順。構造体のキーは本物の `std::map` と同じ回数・同じ順に `operator<` を呼ぶ（トレースにも同じ回数の呼び出しが現れる）。`operator<` のない構造体のキーは、使う所で g++ と同じ `CompileError`。キーを `m[{1, 2}]` と `{ }` で書ける（0.1.14 までは `Unsupported`）。値の JSON は `map` と同じ形で、キーは `pair`・構造体の値。`map<K, V, Cmp>` は、誤った `CompileError` でなく `Unsupported` にした |
| 0.1.14 | 2026-12-14 | `deque` が使える（[ADR-043](adr/ADR-043-deque.md)。0.1.13 までは `Unsupported`）。`push_front`・`pop_front`・`emplace_front` のほかは `vector` と同じ。先頭に足しても、前に取った参照・ポインタは同じ要素を指したまま（本物と同じ）。使えなくなったイテレーター・消した要素を指す参照は `UndefinedBehavior`（`-D_GLIBCXX_DEBUG` と同じ所で止める）。値の JSON は `vector` と同じ形で、`class` は `deque<int>` など。`vector<int> w(v.begin(), v.end())`（イテレーターの範囲から作る）を、誤った `CompileError` でなく動くようにした。`v == w`（`vector` どうしの比べる演算）を、誤った `CompileError` でなく `Unsupported` にした |
| 0.1.13 | 2026-12-14 | `multiset` が使える（[ADR-042](adr/ADR-042-multiset.md)。0.1.12 までは `Unsupported`）。同じ値は libstdc++ と同じく同じ値の後ろに入れる（自分で書いた比べ方は本物と同じ順に呼ぶ）。`count(x)` は同じ値の数、`erase(x)` は同じ値をすべて消し、`insert` は入れた要素のイテレーターを返す。値の JSON は `set` と同じ形で、`class` は `multiset<int>` など。イテレーターは同じ値の要素を見分ける（`erase(it)` で消した要素のイテレーターだけが `UndefinedBehavior`）。`set` の `auto r = s.insert(x);` を、誤った `CompileError` でなく `Unsupported` にした |
| 0.1.12 | 2026-12-14 | `size_t`・`ptrdiff_t` と `<stdint.h>`（C++ は `<cstdint>` も）の `int32_t`・`uint8_t`・`int64_t` などの型と `INT32_MAX`・`SIZE_MAX` などのマクロが使える（[ADR-041](adr/ADR-041-standard-typedefs.md)。0.1.11 までは `size_t` が `two or more data types in declaration specifiers` の `SyntaxError`、`<stdint.h>` は `Unsupported`）。どのヘッダーでどの名前が使えるかは gcc・g++ と同じ（C++ では `<iostream>` だけで `size_t`・`int32_t` が使え、`std::int32_t` は `<cstdint>` だけ）。値の JSON の `type` は元の型（`size_t` は `unsigned long`）。C++ の `string::npos`・`std::string::npos` も使える（0.1.11 までは誤った `SyntaxError`） |
| 0.1.11 | 2026-12-14 | `unordered_map`・`unordered_set` が使える（[ADR-040](adr/ADR-040-unordered-containers.md)。0.1.10 までは `Unsupported`）。範囲 `for` で回す順・`bucket_count()` は libstdc++ と同じ（ハッシュ・バケツの数の増え方・入れる位置をまねる）。値の JSON は `map`・`set` と同じ形で、`class` が `unordered_map<string, int>` など、要素は本物の並びの順。メソッドは `map`・`set` と同じものと `bucket_count`・`load_factor`・`reserve`・`rehash`。イテレーターは前にしか進めない（`--it` は `CompileError`、`prev` は `UndefinedBehavior`）。バケツが増えた（再ハッシュ）あとに前のイテレーターを使うのは `-D_GLIBCXX_DEBUG` と同じ文面の `UndefinedBehavior`。`map` の要素を合わない型で受けるときの `CompileError` の英語を g++ と同じ `'std::pair<const int, int>'` にした |
| 0.1.10 | 2026-12-13 | 自分のクラスにメンバー関数 `begin()`・`end()` を書いて範囲 `for` で回せる（イテレーターはクラスの中に書いたイテレーターのクラス・ポインタ・`vector` のイテレーター。`begin()`・`end()`・`operator!=`・`operator*`・`operator++` は g++ と同じ順に呼ばれ、トレースに現れる。[ADR-039](adr/ADR-039-user-iterable.md)。0.1.9 は `CompileError`）。単項の `operator*`・`operator->`、クラスの中のクラス（型の名前は `Range::Iter`）・`using`・`typedef`、戻り値の `auto` も使える。`const` の参照を返す関数の結果への代入を `CompileError` にした（0.1.9 は通していた）。C++ のポインタと整数の変換・`void` の値の `CompileError` の英語を g++ の文面にした。クラスの中の `enum` は、誤った構文エラーでなく `Unsupported` |
| 0.1.9 | 2026-12-13 | `vector`・`string`・`map`・`set` のイテレーターを変数に入れて使える（`*it`・`it->first`・`++it`・`it + n`・`it2 - it1`・`v.erase(it)`・`v.insert(it, x)`・`m.find(k)`・`s.lower_bound(x)`・`v.reserve(n)`・`v.capacity()`・`<algorithm>` の `find`・`count`・`max_element`・`min_element`・`lower_bound`・`upper_bound`・`binary_search`・`<iterator>` の `distance`・`next`・`prev`・`advance`。[ADR-038](adr/ADR-038-iterators.md)。0.1.8 は `Unsupported`）。`end()` の要素を使う・`push_back` などで使えなくなったイテレーターを使う・別々のコンテナのイテレーターを比べるのは、`-D_GLIBCXX_DEBUG` と同じ文面の `UndefinedBehavior`（容量は libstdc++ と同じ増え方）。値の JSON の `iterator` に指すコンテナ（`target`）を足した。`std::find_if` などを「`std` にない」と言っていたのを、`Unsupported` に直した。トレースでは、`v.begin()` などが値として評価されるので（範囲から作る `priority_queue`・`set` もイベントが増える）、`vector` の要素を指すポインタ・参照の `target`・`key` が要素になるので、0.1.8 と違う題材がある（出力・止まる所の数は同じ） |
| 0.1.8 | 2026-12-13 | `priority_queue`・`set` の比べ方に、ラムダ式（`auto cmp = [](…) { … };` の `decltype(cmp)`）が使える。`pq(cmp)`・`s(cmp)` とラムダ式を渡して作る（[ADR-037](adr/ADR-037-lambda-comparators.md)。0.1.7 は `Unsupported`）。比べ方のラムダ式は本物と同じ回数・同じ順に呼ばれ、トレースに現れる。値の JSON の `class` は `priority_queue<int, vector<int>, decltype(cmp)>` と書く。ラムダ式を渡さずに作ると、g++ と同じ文面の `CompileError` |
| 0.1.7 | 2026-12-13 | `priority_queue`・`set` に、`operator<` を書いた構造体の要素（`greater` なら `operator>`）と、`operator()` を書いた比べ方の型が使える（[ADR-036](adr/ADR-036-user-comparators.md)。0.1.6 は `Unsupported`）。比べ方の関数は本物と同じ回数・同じ順に呼ばれ、トレースに現れる（`set` は libstdc++ と同じ赤黒木の形で比べる）。値の JSON の `class` は `set<string, ByLen>` のように比べ方の型の名前を書く。コンストラクタのない構造体の `emplace` に同じ型の値を 1 つ渡す書き方（`pq.emplace(Node{3, 5})`）を `CompileError` にしていたのを直した。`decltype`・添字の `{ }`（`m[{1, 2}]`）は `CompileError`（構文エラー）でなく `Unsupported` にした |
| 0.1.6 | 2026-12-13 | 範囲 `for` の外の構造化束縛の宣言（`auto [q, r] = divmod(17, 5);`・`auto &[a, b] = p;`・`const auto &[k, v] = f();`。関数の中）が動く（[ADR-035](adr/ADR-035-structured-binding-declarations.md)。0.1.5 は `Unsupported`）。`vector<vector<pair<int, int>>>` のような 3 重のテンプレートの宣言を、式と読んで誤りと言っていたのを直した |
| 0.1.5 | 2026-12-13 | `queue`・`stack`・`priority_queue`（`less`・`greater`）・`set` が動く（`<queue>`・`<stack>`・`<set>`・`<functional>`。[ADR-034](adr/ADR-034-queue-stack-set.md)。0.1.4 は `Unsupported`）。値の JSON は `vector` と同じ形（`{"type": "list", …}`）。範囲 `for` の `{ … }`（`for (int x : {1, 2})`）を、構文の誤りでなく `Unsupported` と言う |
| 0.1.4 | 2026-12-13 | `pair`（`make_pair`・比べる演算・比べ方の関数を渡さない `sort`）、式の中の `{ }`（`return {a, b};`・`v.push_back({x, y})`・`p = {1, 2}`・`f({1, 2})`）、`v.emplace_back(…)` が動く（[ADR-033](adr/ADR-033-pair.md)。0.1.3 は `Unsupported`、式の中の `{ }` は構文の誤り）。`pair` の値の JSON は構造体と同じ形（`{"type": "struct", …}`。型の名前は `pair<int, int>`） |
| 0.1.3 | 2026-12-12 | C++ の可変長引数の関数（ふつうの関数の `...`・`<cstdarg>`）が動く（[ADR-032](adr/ADR-032-cpp-variadic-functions.md)。0.1.2 は `Unsupported`）。値の JSON の形は C と同じ |
| 0.1.2 | 2026-12-12 | C の可変長引数の関数（`...`・`<stdarg.h>`）が動く（[ADR-031](adr/ADR-031-variadic-functions.md)。0.1.1 は `Unsupported`）。値の JSON に、変数 `...` と `va_list` のポインタが出る（形は今のポインタ・配列と同じ） |
| 0.1.1 | 2026-12-12 | エンジンの抜けを直した（[ADR-029](adr/ADR-029-structured-bindings.md)・[ADR-030](adr/ADR-030-engine-gaps.md)）：範囲 `for` の構造化束縛 `for (auto& [k, v] : m)` が動く（0.1.0 は `internal-error`）。本物にある標準の関数（`isblank`・`find` など）・`auto it = v.begin();`・例外の変数・`FILE`・`...` の関数・可変個のテンプレートは、「宣言されていません」・型の誤りでなく `Unsupported`。map のキーの書き換え（`p.first = …`）は g++ と同じ `CompileError`。API・トレースの欄・値の JSON の形は同じ |
| 0.1.0 | 2026-12-12 | 最初の版。共通コア `multilang-core-2026.12.08` |

## 作る人へ（このリポジトリの中の手順）

- 配布物を作る：`node scripts/build-lib.mjs`（`dist/` に今のソースの `c-interpreter.js`・`cpp-interpreter.js` と 2 つの CLI）。サイトのビルド（`scripts/build.mjs`）も `web/lib/` に置く（手元の確認用）
- 版を出す：`src/lib/version.js` の版と、この文書の変更の記録を書き、コミットしてから `node scripts/build-lib.mjs --release`（作業ツリーがきれい・共通コアの作業ツリーが CI のタグと同じ・タグがまだない、を確かめる）。前の版との違いは `node scripts/compare-lib-release.mjs` で見る。Release の作成（タグ `cpp-interpreter-vX.Y.Z` に 4 つのファイル）は、田中さんの確認を取ってから
- 公開：公開のワークフローが、Pages の `lib/` を Release に出した版だけに置き換える（`scripts/lib-releases.mjs`）
- Release に出していない変更があると、`npm run doctor` が知らせる
- 標準ライブラリの数え上げ：エンジンを変えたら `node tests/tools/library-limits.mjs classify`（gcc は要らない）、gcc を新しくしたら `extract`
- 計画と経緯は [library-plan.md](library-plan.md)、決定は [ADR-028](adr/ADR-028-interpreter-library.md)
