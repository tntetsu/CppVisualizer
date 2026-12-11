# インタープリター単体の配布の計画（c-interpreter・cpp-interpreter）

- ステータス: 3 節は**採用**（2026-12-11、田中さん「計画の案のとおりで進めてください」）。決定の形にしたものが [ADR-028](adr/ADR-028-interpreter-library.md)（2026-12-12 に採用）
- 出発点: PyVisualizer の [multilang-plan.md の 8 節](../../PyVisualizer/docs/multilang-plan.md)（言語で同じにする決めごと 10 個・手順 6 つ・Java の例・気をつけること）、PyVisualizer の [ADR-019](../../PyVisualizer/docs/adr/ADR-019-interpreter-library.md)・[library-plan.md](../../PyVisualizer/docs/library-plan.md)、JavaVisualizer の [ADR-017](../../JavaVisualizer/docs/adr/ADR-017-interpreter-library.md)・[ADR-018](../../JavaVisualizer/docs/adr/ADR-018-engine-gaps.md)・[library-plan.md](../../JavaVisualizer/docs/library-plan.md)。この計画は、そこから **C/C++ に固有の所だけ**を決める。Python・Java に合わせた所と変えた所は 4 節にまとめる

## 1. ねらい

Python・Java と同じ。教育の研究者・教材の作り手が、ブラウザだけで C・C++ のプログラムの実行過程（式の評価の単位のトレース）を取り出し、自分の可視化・自動採点・学習ログの分析に使えるようにする。

C/C++ で特に役に立つ所：

- **未定義動作を、止めて説明する**（範囲外の添字・解放後の使用・二重解放・未初期化の値の読み出し・ヌルポインタの参照・符号付き整数のあふれ）。本物の処理系では結果が決まらず、自動採点で「たまたま通る」誤りを、種類つきで受け取れる
- **メモリを箱と矢印の形で受け取れる**（ポインタが「どの箱の、どこ」を指すか、解放した・スコープが終わった箱、解放し忘れた箱）
- gcc・g++ と同じ文面のコンパイルエラー（英語）と、初学者向けの日本語の説明

## 2. 今のエンジンで分かったこと（読んだ所）

| 事柄 | 今の作り | 配布で要ること |
|---|---|---|
| 実行の入口 | `runC(source, { maxSteps, stdin, lang: 'c'\|'cpp', noticeLang })`（`src/engine/c-debugger.js`）。`parse` → `check`（静的な検査）→ `collectNotices`（注意）→ 評価。返すのは `{ ast, trace, consoleLogs, exitCode, stdout: バイトの配列, leaks }` | 表の層 `run` が包む。`runC` は変えない |
| C と C++ | 1 つのエンジン。`lang` が `'c'`・`'cpp'` で、読み方（ヘッダー・`NULL` の意味・`void *` の変換など）を変える（ADR-009） | 3.1（配布物を分けるか）。**`lang` の名前がライブラリの「メッセージの言語」と重なる** |
| 誤り | `CSyntaxError`（`gcc` 欄）・`CUnsupportedError`（`unsupported`）・`CCompileError`（`gcc` 欄）・`CRuntimeError`（`kind`・`english` 欄）、字句の `LexError`（`english` 欄）、捕まえられなかった C++ の例外は `kind: 'uncaught'` の `CRuntimeError` になる。実行時の誤りは共通コアの `ExecutionError` に包まれる（`partialTrace`・`stdout`） | `status` と `error` に振り分ける（3.3）。**英語の文面はすでにどの誤りも欄に持っている**ので、Java のような 1 行の変更は要らない（3.4） |
| 実行時の誤りの種類 | `kind` が 12 種類：`out-of-bounds`・`use-after-free`・`double-free`・`uninit`・`null`・`dangling`・`overflow`・`div-zero`・`bad-free`・`stack-overflow`・`uncaught`・`other`。**`other` が 24 か所**あり、中に「まだ対応していません」（`vector::名前`・`memset` の 0 以外・型の違う `memcpy`）、C++ の例外（`std::length_error`・`std::bad_array_new_length`）、`return` のない関数の終わり、別の箱どうしのポインタの引き算などが混ざる | `error.type` にそのまま出すと、**利用者が「学習者の誤り」と「ツールの未対応」を分けられない**（3.3） |
| 英語の文面 | エラーを作る所で `registerEnglish(日本語, 英語)` を呼び、ページで 1 つの表（上限 2,000 件）に入れる（Java と同じ）。画面は言語プロファイルの `localizeCError` で引く | 表の層は表を引かず、誤りの欄から作る（Java と同じ） |
| 値の表現 | ADR-002：`int` 以下は number、8 バイトの整数は BigInt、`float`・`double` は number（区別しない）、`char` は `CChar`、`bool` は boolean、ポインタは `CPtr { base: 箱, offset: バイト, to: 型 }`（ヌルは null）、変数を指すポインタは `CVarRef`、配列は印（`__c`）つきの JS 配列、構造体・クラスは `CStruct`、未初期化は `UNINIT`。C++ は `CppString`・`CppMap`・`CRef`（参照）・`CIter`・`CFnPtr`・`CClosure`・`CStream`・`CManip`・`CppException`。呼び出しの値に `JSFunction` | 値の JSON の形（3.5）。**`int` と `double` の値は、値だけでは区別できない**（どちらも number）|
| 箱の印 | 配列・構造体・`malloc` の領域は `__c` に、箱の番号 `id`（実行を通して同じ）、置き場所 `region`（`stack`・`heap`・`static`・`rodata`）、見せかけのアドレス `addr`、`freed`・`dead`、型 `ctype` を持つ | ポインタの指す先を、箱の番号で JSON にできる |
| 宣言の型 | フレームの `varTypes`、グローバルの `globalTypes`（`'int [3]'`・`'int *'`・`'struct P'`。文字列） | Java と同じイベントの `types` が作れる（3.7） |
| 値の表示 | 言語プロファイル（`src/lang/c.js`）の `literal`（`'a'`・`&a[1]`・`"hi"`・`?`）。利用者のコードを呼ばない | `repr` は実行を渡さない形で足りる（3.6） |
| 注意 | `lang/c.js` は読み込むと **`BigInt.prototype.toJSON` を書き換える**（画面の都合） | 表の層は `src/lang/` を読み込まない（利用者のページのグローバルを変えない。テストで確かめる） |
| 解放し忘れ | `leaks`（`bytes`・`line`・`type`・`how`）と、最後のイベントの `leaked`（解放し忘れた箱の複製） | 結果に `leaks` を足す（3.7） |
| 決まらない値 | `rand()` は glibc の `random()` と同じ列（種が同じなら本物と同じ）、`time()` は決まった値、アドレスは見せかけ（実行のたびに同じ） | 保証として `library.md` に書く |
| 標準ライブラリ | C のヘッダー 9 つ（`KNOWN_HEADERS`）、関数 56 個（`BUILTINS`）、「まだ対応していません」と言う関数 68 個（`check.js` の `UNSUPPORTED_LIBRARY`）。C++ のヘッダー 8 つ（`iostream`・`string`・`vector`・`map`・`algorithm`・`utility`・`stdexcept`・`exception`）と C のヘッダーの C++ の名前 | Known Limitations の数え上げ（6 節） |
| 確認用の CLI | `scripts/run.mjs main.c [入力のファイル]`（拡張子で C と C++ を分ける）。日本語のメッセージだけ | 表の層の上に書き直す |

試して分かった、エンジンの抜け（6 節で Known Limitations に入れる候補。直すかは別に尋ねる）：

- `isblank` など、`UNSUPPORTED_LIBRARY` にない標準の関数を使うと「`isblank` が宣言されていません」になる（本物は動く。「まだ対応していません」と言うべき）
- 可変長引数の関数（`int s(int n, ...)`）を呼ぶと「引数の数が合いません」になる（台帳 XR-052。本物は動く）
- 構造化束縛（`for (auto& [k, v] : m)`）でエンジンの誤り（`Cannot read properties of null`）になる（台帳 XR-054）。ライブラリでは `internal-error`

## 3. 決めること（ADR-028 の案）

8 節の決めごとはそのまま使う（置き場所・export の名前・`run` は投げない・`error` の欄・Pages の `lib/` には Release に出した版だけ・既定は英語・`0.MINOR.PATCH`・前の Release と比べる道具・Release の作成は毎回確認）。C/C++ で決めるのは次の 7 つ。

### 3.1 C と C++：配布物を 2 つに分け、版と Release は 1 つ

**案：配布物は 2 つ（`c-interpreter.js`・`cpp-interpreter.js`）。中身は同じエンジンで、C として読むか C++ として読むかだけが違う。版の数え方・Release・変更の記録は 1 つにする。**

| もの | 名前 |
|---|---|
| ライブラリ | `c-interpreter.js`（C17 として読む）・`cpp-interpreter.js`（C++ として読む）。どちらも ES モジュール 1 つ、先頭にライセンスの表示 |
| CLI | `c-interpreter-cli.mjs`・`cpp-interpreter-cli.mjs`（ファイルの拡張子でなく、CLI の名前で言語が決まる） |
| 利用例 | `lib/example.html` 1 枚（C と C++ を選ぶ欄） |
| Pages | `lib/c-interpreter-X.Y.Z.js`・`lib/cpp-interpreter-X.Y.Z.js` と、最新の写し `lib/c-interpreter.js`・`lib/cpp-interpreter.js`（C 版のサイト `…/c/` の下には置かない。`…/CppVisualizer/lib/` の 1 か所） |
| Release | タグ `cpp-interpreter-vX.Y.Z` 1 つに、4 つのファイルを添付する |
| 版 | `VERSION` は両方で同じ。`BUILD` に `language: 'c'`・`'cpp'` を足す |

理由：

- **API が Python・Java とまったく同じになる**。1 つにまとめると、C か C++ かを選ぶ引数が要るが、`lang` はすでに「メッセージの言語」（`'en'`・`'ja'`）の名前で、別の名前（`language` など）を足すと、言語で API が違う所が 1 つ増える
- 選び忘れが起きない。C のプログラムを C++ として読むと、`int *a = malloc(…)` がコンパイルエラーになる（C++ では `void *` から暗黙に変換できない）。逆に、C++ のプログラムを C として読むとほぼ全部が誤りになる。既定の値をどちらにしても、片方の利用者が引っかかる
- 画面も 2 つのサイト（CVisualizer・CppVisualizer）に分けている。8 節も `<言語>` に `c`・`cpp` を挙げている
- 版を 1 つにするのは、エンジンが 1 つで、トレースの中身が変わるときはいつも両方が一緒に変わるから。タグを 2 つにすると、同じ中身の Release が 2 つずつ並ぶ

退けた案：1 つの `cpp-interpreter.js` に `run(source, { language: 'c' })`。ファイルは 1 つで済むが、上の 2 つの理由で勧めない。

### 3.2 プログラムの形

`run(source)` の `source` は 1 つのファイルの中身。`main` が要る（今のエンジンと同じ）。`#include` は標準のヘッダーだけ（`#include "…"` の自作のヘッダー・複数のファイルは扱わない）。コマンドラインの引数（`argc`・`argv`）は渡せない（`main(void)`・`main()` の形と、`int main(int argc, char *argv[])` を受け付けるかは今のエンジンのまま。実装のときに確かめて `library.md` に書く）。

### 3.3 status と error

| 起きたこと | `status` | `error.type` | `error.message`（英語） | `error.message`（日本語） |
|---|---|---|---|---|
| 構文エラー（字句の誤りも） | `syntax-error` | `SyntaxError` | gcc の文面（`expected ';' before '}' token`）。ないときは英語の本文 | 「構文エラー（N行目）: 」を除いた本文 |
| まだ対応していない構文・ヘッダー | `syntax-error` | `Unsupported` | `goto is not supported yet` など | 同上 |
| コンパイルエラー（静的な検査。エンジンが gcc より厳しく止めるもの・順序の決まっていない書き換えを含む） | `syntax-error` | `CompileError` | gcc の文面 | 「コンパイルエラー（N行目）: 」を除いた本文 |
| 未定義動作を見つけた | `runtime-error` | `UndefinedBehavior:<種類>`（`UndefinedBehavior:out-of-bounds` など。種類は下の表） | AddressSanitizer・UBSan に寄せた文面（今の `english` 欄） | 「実行時エラー（N行目）: 」を除いた本文 |
| 本物でも異常終了する誤り（0 での整数の割り算など） | `runtime-error` | 同上（`UndefinedBehavior:div-zero`） | 同上 | 同上 |
| 捕まえられなかった C++ の例外 | `runtime-error` | 投げた型の名前（`std::out_of_range`・自作のクラスの名前） | `what()` の文面（ないときは null） | 説明の文＋ `what()` |
| 実行中に見つけた「まだ対応していません」（`vector` のまだないメソッド・`memset` で 0 以外のバイト・型の違う `memcpy` など） | `runtime-error` | `Unsupported` | `std::vector::emplace_back is not supported yet` など | 本文 |
| 呼び出しが深すぎる | `runtime-error` | `StackOverflow` | `stack overflow` | 深さの説明 |
| ステップ数の上限 | `step-limit` | null | `Execution stopped: exceeded the maximum of N steps`（Python・Java と同じ） | 共通コアの日本語の文 |
| エンジンの誤り | `internal-error` | null | JS の誤りの文面そのまま | 同じ |

- `error` は `{ type, message, line, column }`（Python・Java と同じ欄。`exit()` の終了コードは `error` でなく結果の `exitCode`）
- `exit(3)`・`return 3;` で終わったときは `status: 'ok'`、`exitCode: 3`（本物と同じく、誤りではない）
- 未定義動作の種類（`<種類>`）は今の `kind` の名前を使う：`out-of-bounds`（範囲外の読み書き）・`use-after-free`・`double-free`・`bad-free`（`malloc` で得ていない場所の `free`・`new[]` と `delete` の組み違い）・`uninit`（値を入れていない場所を読んだ）・`null`（ヌルポインタの参照）・`dangling`（スコープが終わった変数を指すポインタの参照）・`overflow`（符号付き整数のあふれ・シフトの幅・範囲外の変換）・`div-zero`・`pointer`（別の箱どうしのポインタの引き算・比べ方）・`missing-return`（値を返す関数が `return` せずに終わった）・`other`
- **今の `kind: 'other'` の 24 か所を、実装のときに分け直す**（`Unsupported`・C++ の例外の型・`pointer`・`missing-return` など）。画面の表示は変わらない（`kind` は画面では使っていない。test:dom で確かめる）。エンジンの変更は `kind` の名前だけ
- `UndefinedBehavior:` の前置きにしたのは、利用者が `type.startsWith('UndefinedBehavior:')` で「学習者のコードの誤り」を、`Unsupported` で「このツールが扱えないもの」を、文字列 1 つから分けられるように（自動採点で、ツールの未対応を学習者の減点にしないため）
- 捕まえられなかった例外は Java の「例外のクラスの完全な名前」と同じ考え。今のエンジンは型の名前と `what()` を文面に埋め込んでいるだけなので、`CRuntimeError` に欄（`cppType`・`what`）を 2 つ足す（エンジンの変更は 2 行）
- コンパイルエラーは Java と同じく `syntax-error` に入れ、`error.type` で分ける。Java と違い、**`Unsupported` を構文エラーから分ける**（`CUnsupportedError` の `unsupported` の印がすでにある）
- `runtime-error`・`step-limit` でも、そこまでの `trace`・`output` を返す
- `maxSteps` の既定は 100,000（今の `runC`・Python・Java と同じ）
- **捕まえない未定義動作**（`library.md` に書く）：順序の決まっていない読み書きは、静的な検査で見つかる形（`i = i++ + 1`）だけ（CompileError）。型の違うポインタを通した読み書き（`char *` で `int` を読む・`union`）は「まだ対応していません」で止める（未定義動作かどうかを判断しない）。データ競合（スレッドがない）。評価の順序が決まっていないだけのもの（`f() + g()`・引数の順）は左から評価する（未規定。本物の gcc は引数を右から評価する。ADR-003）

### 3.4 英語の文面の作り方

表の層は `registerEnglish` の表を引かず、誤りの欄から作る（Java と同じ。1 ページで何百回も `run` を呼ぶと古い分が押し出されうるため）。C/C++ のエンジンは、どの誤りもすでに英語の欄を持つので、Java のような欄を足す変更は要らない（3.3 の `cppType`・`what` だけ）。

- 構文エラー：`e.gcc ?? 英語の本文`（`CUnsupportedError` は作るときに英語の本文を `gcc` 欄に入れている）。字句の誤りは `LexError` の `english`
- コンパイルエラー：`e.gcc ?? 日本語の本文`
- 実行時のエラー：`e.english`。捕まえられなかった例外は `what()`
- 上限：共通コアの `RangeError` を `[MaxSteps]` の印で見分け、表の層が英語の文を作る（Python・Java と同じ）
- 確かめ方：全部の題材・`tests/` のエラーになるプログラムで、表の層の英語と、画面の `localizeCError` の英語の本文が同じ（Java と同じテスト）

### 3.5 値の JSON の形

8 節の 3（`type` で種類、入れ物は `items`・`entries`、オブジェクトは `class`・`attrs`、2 か所から指す所・循環は `id`・`ref`）に合わせる。`toJSON` は利用者のコードを呼ばない。

| C/C++ | JSON |
|---|---|
| `char`・`signed char`・`unsigned char` | `{ "type": "char", "code": 97, "value": "a" }`（`value` は表示できる ASCII のときだけ。`'\0'`・`'\n'`・負の値・UTF-8 の 1 バイトは `code` だけ） |
| `short`・`int`・`unsigned int`・`enum` の値 | 数そのまま（`3`） |
| 8 バイトの整数（`long`・`long long`・`unsigned long`・`size_t`） | `{ "type": "int64", "value": "9223372036854775807" }`（いつもこの形。値の文字列は、符号なしの型なら 0 以上の 10 進） |
| `float`・`double` | 数そのまま（`3.5`）。`Infinity`・`-Infinity`・`NaN` は `{ "type": "double", "value": "NaN" }` |
| `bool`（`_Bool`） | `true`・`false` |
| ヌルポインタ | `null` |
| 値を入れていない（未初期化） | `{ "type": "uninit" }` |
| ポインタ | `{ "type": "pointer", "to": "int", "target": 箱, "offset": 4, "path": "[1]" }`。`target` は指す箱（下の「箱」。同じイベントで 2 度目からは `{ "type": "ref", "id": 1 }`）、`offset` は箱の始めからのバイト数、`path` は箱の中の位置の C の書き方（`[1]`・`.next`・`[1][0]`。箱の外を指しているときは null）、`address` は見せかけのアドレス（`"0x7ffc…"`） |
| 変数を指すポインタ（`&x`、`x` が `int` などの変数） | `{ "type": "pointer", "to": "int", "variable": "x", "frame": 1 }`（`frame` はフレームの `callId`。グローバル変数なら null） |
| 関数へのポインタ | `{ "type": "function", "name": "add" }` |
| 配列（箱） | `{ "type": "array", "elemType": "int", "id": 1, "region": "stack", "items": [...] }`（2 次元は配列の配列。中の配列は `id` を持たない） |
| 構造体・クラスのオブジェクト（箱） | `{ "type": "struct", "class": "Point", "id": 2, "region": "stack", "attrs": { "x": 1, "y": 2 } }`（`class` は C では `struct` のタグ、C++ ではクラスの名前。派生クラスは実際のクラスの名前で、`attrs` は基底クラスのフィールドが先） |
| `malloc`・`new` の領域（箱） | 配列か構造体の形に `"region": "heap"`・`"alloc": "malloc"`（`new`・`new[]`）。解放したら `"freed": true` |
| 箱の共通の欄 | `id`（箱の番号。**実行を通して同じ**で、イベントをまたいで同じ箱を追える）・`region`（`stack`・`heap`・`static`・`rodata`＝文字列リテラル）・`address`（見せかけのアドレス）・`freed`・`dead`（スコープが終わった）は true のときだけ |
| `std::string` | `{ "type": "string", "value": "hello" }`（バイトを UTF-8 として読む。値なので `id` を持たない） |
| `std::vector` | `{ "type": "list", "class": "vector<int>", "items": [...] }` |
| `std::map` | `{ "type": "map", "class": "map<string, int>", "entries": [[k, v], ...] }`（キーの順） |
| `pair`（`map` の要素） | `{ "type": "struct", "class": "pair<string, int>", "attrs": { "first": …, "second": … } }` |
| 参照（`int &r = x`） | `{ "type": "reference", "to": "int", "variable": "x", "frame": 1 }` か `"target"`・`"path"`（ポインタと同じ形で、`type` だけが違う） |
| イテレーター | `{ "type": "iterator", "class": "vector<int>::iterator", "index": 2 }` |
| ラムダ式 | `{ "type": "lambda", "name": "lambda#1" }` |
| 例外のオブジェクト | `{ "type": "exception", "class": "std::out_of_range", "message": "…" }` |
| `cout`・`cin`・`endl` | `{ "type": "stream", "name": "cout" }`・`{ "type": "manipulator", "name": "endl" }` |
| 組み込みの関数（呼び出しの `callee` の値） | `{ "type": "function", "name": "printf" }`（**JS の関数・内部の印を出さない**。Java の 0.1.0 の漏れ） |

- **`int` と `double` は値だけでは区別できない**（エンジンがどちらも JS の数で持つ。ADR-002）。`3` が `int` の 3 か `double` の 3.0 かは、3.7 の `types`（変数）・`elemType`（配列）・クラスの宣言（フィールド）で分かる。式の値（`value`）には型を付けない（イベントがノードの型を持たないため。必要になったら、評価器がイベントに型を書く変更が要る）
- `id` は箱の番号（エンジンの `__c.id`）にする。Python・Java の `id` は「そのイベントの中で 2 度出てきた物にだけ、出てきた順に付ける番号」だが、C の箱は番号をもともと持ち、ポインタは「箱を指す」のが本質なので、**箱にはいつも `id` を付け、トレースを通して同じ番号にする**（研究者が、`malloc` の 1 つの領域をイベントをまたいで追える）。2 度目からを `{ "type": "ref", "id": … }` にするのは同じ
- 表にない値は `{ "type": "unknown" }` にするが、**全部の題材・`tests/cases/` のトレースに `unknown` が 1 つも出ないことを、最初からテストにする**（Java の 0.1.0 の漏れ。8 節の「気をつけること」）

### 3.6 repr・typeName

- `repr(value)`：画面と同じ C の書き方（`'a'`・`&a[1]`・`{1, 2, 3}`・`Point{1, 2}`・`"hi"`・`?`・`NULL`（C++ では `nullptr`））。**利用者のコードを呼ばない**ので、Java のような第 2 引数（実行の結果）は要らない（Python と同じ形）。C++ の `operator<<` の多重定義は呼ばない
- `typeName(value)`：値が型を持つもの（配列 `int [3]`・構造体 `struct P`・ポインタ `int *`・`char`・`std::string`・`vector<int>`・`map<…>`）は型の名前。**値だけでは型の決まらない数（`int`・`double` など）は null** にする（決めつけると、`double` の 3.0 を `int` と答える）。`library.md` で「宣言の型は `types` を見る」と書く

### 3.7 トレースの欄・結果の欄

- イベントの欄は 8 節の 4 と同じ（`phase`・`nodeType`・`loc`・`end`・`depth`・`callDepth`・`callStack`・`env`・`value`・`matchIdx`・`flow`）
- **`types`**：Java と同じく、`env` を出すとき、イベントの `env` に出てくる名前 → 宣言の型（`'int'`・`'int *'`・`'int [3]'`・`'const char *'`・`'vector<int>'`。グローバル変数も同じ名前で）。フレームの `varTypes`・`globalTypes` から、`env` にある名前だけに絞る（Java の ADR-017 の決定 6 と同じ理由）
- 結果に C/C++ の欄を 2 つ足す：`exitCode`（`main` の戻り値・`exit()` の引数。誤りで止まったときは null）と `leaks`（解放し忘れた領域：`{ bytes, line, type, alloc }` の並び。Python・Java にはない）
- `output` は Python・Java と同じく出力の行の配列（標準出力のバイトを UTF-8 として読み、改行で分ける。`printf` の出力と `cout` の出力を出した順に。実装で ADR-028 を直した）
- `consoleLogs` には、画面と同じく、注意（gcc が警告するが止めない書き方。ADR-007）と解放し忘れの知らせを、`lang` の言語で入れる
- 最後のイベントの `leaked`（解放し忘れた箱の複製）は画面の都合なので、`traceToJSON` には書かない（`leaks` で足りる）。`frameEnvs`・`globalBlockVars` も書かない（Python・Java と同じ）
- C/C++ で足した `nodeType`（`VariableDeclaration`・`UpdateExpression`・`CaseMatch`・`LoopBinding`・`CatchBinding`・`ThrowStatement`・`FieldInit`・`DoWhileStatement` など。ADR-003）は `library.md` の表に書く

## 4. Python・Java に合わせた所と、変えた所

**合わせた所**（8 節の決めごとと Java の例をそのまま）：置き場所はこのリポジトリ・npm に出さない・export の名前の一覧・`run` は投げない・`error` の 4 つの欄・上限とエンジンの誤りでは `error.type` が null・上限の英語の文面・コンパイルエラーは `syntax-error` で `error.type` で分ける・既定の言語は英語・英語は誤りの欄から作る・イベントの `types`・`maxSteps` の既定 100,000・Pages の `lib/` には Release に出した版だけ・`0.MINOR.PATCH`・前の Release と比べる道具・Release に出していない変更の doctor の知らせ・入れ物は `items`・`entries`、オブジェクトは `class`・`attrs`、2 度目からは `{type: 'ref', id}`・`unknown` が出ないテスト

**変えた所と理由**：

| # | 変えた所 | 理由 |
|---|---|---|
| 1 | 配布物を 2 つ（`c-interpreter.js`・`cpp-interpreter.js`）、版とタグは 1 つ（`cpp-interpreter-vX.Y.Z`） | 3.1。1 つのエンジンで 2 つの言語。API を Python・Java と同じに保つ |
| 2 | `error.type` に `Unsupported` と `UndefinedBehavior:<種類>` を置く | 3.3。C には「例外のクラス」がない。学習者の誤りとツールの未対応を分けられるように |
| 3 | 結果に `exitCode`・`leaks` を足す | 3.7。C では終了コードと解放し忘れが実行の結果の一部 |
| 4 | 箱の `id` を、イベントの中の出てきた順でなく、実行を通して同じ箱の番号にし、箱にはいつも付ける | 3.5。ポインタは箱を指すのが本質。イベントをまたいで追える |
| 5 | 浮動小数点の数を `{type: 'double', value}` で包まず、数そのままにする（`NaN` などだけ包む） | 3.5。エンジンが `int` と `double` を値で区別しない。包むと、`int` の 3 も包むか、`double` の 3.0 を包まないかのどちらかで誤る。型は `types` で |
| 6 | 8 バイトの整数の `type` を `int64` にする（Java は `long`） | C の `long`・`long long`・`unsigned long`・`size_t` はどれも 8 バイトで、エンジンも区別しない。`long` と書くと `long long` の変数が `long` に見える |
| 7 | `typeName` は、値だけで決まらない数には null を返す | 3.6。理由は 5 と同じ |

## 5. 作るもの

Java の写し（ファイルの名前は `java` を `c`・`cpp` に）：

| ファイル | 中身 | Java からの違い |
|---|---|---|
| `src/lib/interpreter.js` | 表の層の本体（`makeInterpreter(language)` が `run`・`createDebugger`・`toJSON`・`repr`・`typeName`・`traceToJSON`・`VERSION`・`BUILD` を作る） | 2 つの言語で共有 |
| `src/lib/c-interpreter.js`・`src/lib/cpp-interpreter.js` | 入口（`makeInterpreter('c')` の結果を同じ名前で export するだけ） | 3.1 |
| `src/lib/to-json.js` | 値の JSON・`repr`・`typeName` | 3.5・3.6。画面の言語プロファイル（`src/lang/c.js`）は読み込まない（`BigInt.prototype` を書き換えるため）。`pointerText`・`charLiteral` は `src/lang/` から読み込まずに済む所へ移すか写す（実装のときに決める） |
| `src/lib/version.js` | `0.1.0` | |
| `scripts/build-lib.mjs` | esbuild で 2 つのライブラリ・2 つの CLI を作る（`@lezer/cpp`・共通コアを中に含める）・`--release` の確かめ | ライセンスの表示に `@lezer/cpp` |
| `scripts/run.mjs` | 表の層の上に書き直す。`--lang`・`--max-steps`・`--trace`・`--no-env`・`--version`・`--stdin`。拡張子で C と C++ を選ぶのは今のまま（配布の CLI は名前で決まる） | 標準出力はバイトのまま、終了コードはプログラムと同じ（今と同じ） |
| `scripts/lib-releases.mjs`・`compare-lib-release.mjs`・`scripts/lib/unreleased.mjs` | **比べる道具は JavaVisualizer の 0.1.1 の形から写す（PyVisualizer からは写さない）**。PyVisualizer の `compare-lib-release.mjs` は今もトレース全体を 1 つの文字列にしてからハッシュを取る（`JSON.stringify(lib.traceToJSON(r.trace))`。2026-12-11 に確かめた）ので、大きいトレースで JS の文字列の上限を超えて落ちる。Java の形は、イベントごとに `traceToJSON([ev])` をハッシュへ足す。C/C++ は箱の中身（配列・構造体・ヒープ）をイベントごとに書くので、Python・Java より 1 つのイベントが大きくなりやすい。題材のうちいちばん大きいトレースで落ちないことをテストにする | 2 つのライブラリを両方比べる |
| `lib/example.html` | 入力欄・C と C++ の選択・実行・止まる所の表 | 例は範囲外の添字（`UndefinedBehavior:out-of-bounds`） |
| `tests/library.test.js` | 配布物とソースの両方で、全部の題材（C 版・C++ 版）と `tests/cases/` を流して同じこと、export の一覧、CLI、Chromium で利用例、`unknown` が出ないこと、`BigInt.prototype` を変えないこと、説明の Known Limitations の例が本当に扱えないこと | `UndefinedBehavior:`・`Unsupported`・`exitCode`・`leaks`・箱の `id` が実行を通して同じ・ポインタの `target`・`path` |
| `docs/library.md`・`library.en.md` | 使い方・API・トレースの形式・値の JSON・Known Limitations・制限・版と変更の記録 | C と C++ を 1 つの説明に（違いは列で） |
| `.github/workflows/ci.yml` | 公開のときだけ `lib-releases.mjs fetch web/lib` | |
| `scripts/build.mjs` | `web/lib/` を作る | |
| ほか | README（日英）の 1 節、`.gitignore`、直下の一覧のテスト、わざと壊す確認（mutation）の通り、doctor の知らせ、ADR-028、development-plan の行、sources-of-truth の行 | |

エンジンの変更は小さい：`CRuntimeError` に `cppType`・`what` の欄、`kind: 'other'` の 24 か所の分け直し。評価器・静的な検査の振る舞いは変えない（test:dom で画面が変わらないことを確かめる）。

## 6. Known Limitations の作り方（本物の gcc・g++・gdb と比べる）

Java は `javap` の一覧とエンジンが持つメソッドを比べた。C/C++ では、**本物の処理系から「標準ヘッダーが宣言している名前」を取り出し、エンジンの 3 つの一覧（使える・「まだ対応していません」と言う・どちらにもない）に振り分ける**。どちらにもないもの（「宣言されていません」と誤って言うもの）は、エンジンの抜けとして数える。

| 対象 | 本物から取る方法 | エンジンの一覧 |
|---|---|---|
| C の標準ヘッダー（`stdio.h` など、C17 の 29 個） | ヘッダーごとに `gcc -std=c17 -aux-info` で宣言された関数の名前を取り出し、そのヘッダーのファイルから来たものに絞る（マクロの名前は `gcc -E -dM`） | `BUILTINS`（56）・`UNSUPPORTED_LIBRARY`（68）・`KNOWN_HEADERS`（9） |
| C++ のヘッダー（`<string>`・`<vector>`・`<map>`・`<algorithm>` など） | `g++ -g` で `std::string`・`std::vector<int>`・`std::map<int, int>` を使う小さなプログラムを作り、`gdb -batch -ex 'ptype std::vector<int>'` でメンバー関数の一覧を取る。`<algorithm>` などの関数は、教材で使う名前の一覧（cppreference から手で写したもの）を g++ でコンパイルできることで確かめる | `STRING_METHODS`・`vector`・`map` のメソッド・`CPP_FUNCS`・`CPP_HEADERS` |
| まだ対応していない構文 | エンジンの `unsupported(…)` の一覧（約 50 か所。`goto`・`union`・可変長配列・ビットフィールド・多重継承・`#include "…"` など） | そのまま表にする |
| 実行時の「まだ対応していません」 | 3.3 で `Unsupported` にした所 | そのまま表にする |

- 一覧の表は、**教材でよく使うのに持っていないもの**を名前で挙げ、残りは「ほかの関数は『まだ対応していません』と知らせる」とまとめる（C17 の標準ライブラリ全部を挙げると長くなりすぎる）
- 一覧を取り出す道具（`tests/tools/` に置く）は、gcc・gdb のある手元でだけ流す。結果は `tests/library-limits.json` に固定し、テストは「固定した一覧の、どちらにもない名前が増えていない」ことと、表の各行の例が本当に扱えないことを確かめる
- **台帳の 4 件は、Known Limitations を書くときに次のように扱う**（直すかは別に尋ねる）：
  - XR-054（構造化束縛でエンジンが落ちる）：0.1.0 では `internal-error` になる例として Known Limitations に書く
  - XR-052 の C の `...`：可変長引数の関数を書くと「引数の数が合いません」になる（本物は動く）と書く
  - XR-049（`<queue>`・`<stack>`・`<set>`・`<unordered_map>`・`pair` の単独の使用）：ヘッダーの表に入れる
  - XR-053（スレッド）：`<thread>` は扱わない、と制限の節に書く（判断は台帳のとおり田中さん）
- 調べる中で見つけたエンジンの抜け（今わかっているのは 2 節の 3 つ）は、0.1.0 では Known Limitations に書き、直すかは田中さんに尋ねる（Python の 0.1.1・Java の ADR-018 と同じ流れ）

## 7. 進め方

1. この計画の案を田中さんに見せる（3 節の 7 つ、特に 3.1・3.3・3.5）
2. 承認のあと、3 節を ADR-028 にして、もう一度承認を取る
3. 実装 → いつものハーネスの確認（coverage:check・test:dom・わざと壊す確認（mutation）。重い確認はほかのリポジトリと重ねない）→ コミット
4. push・Release（`cpp-interpreter-v0.1.0`）・公開は、そのたびに田中さんの確認を取る
5. C/C++ で分かったことのうち、ほかの言語にも効くものを、PyVisualizer の multilang-plan.md の 8 節に書き足す案を出す（PyVisualizer の更新なので許可を取ってから）。今の候補：1 つのエンジンで 2 つの言語を配るときの形（3.1）、`error.type` で「学習者の誤り」と「ツールの未対応」を分ける（3.3。Python・Java にも「まだ対応していません」がある）、値だけで型の決まらない数の扱い（3.5 の 5・6）、画面の言語プロファイルがグローバルを書き換えていないかを確かめる（2 節の注意）

## 8. エンジン・共通コアが変わったとき

Python・Java と同じ（Release に出していない変更を doctor が知らせる、版を出す前に `compare-lib-release.mjs` で前の Release と比べる、共通コアのタグを上げたら PATCH を上げるかを判断する、古い版は直さない）。C/C++ に固有の追加：C と C++ の 2 つのライブラリを、両方とも比べる。
