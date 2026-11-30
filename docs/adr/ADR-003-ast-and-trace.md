# ADR-003: C の AST とトレース

- ステータス: 採用（Phase 0）
- 日付: 2026-11-26

## 背景

画面のビューは、トレースのイベントのノード型（`nodeType`）と AST の形を見て表示を作る。AST のノード型名は、意味が同じ構文には JS（ESTree）の名前を使い、C 固有の構文には新しい型を足す（CLAUDE.md）。JavaVisualizer の ADR-003 で決めたこと（呼び出し先のイベント・`main` をフレームに・`CaseMatch`）は、C でもそのまま使う。

## 利用者に見える例

テストは `tests/adr-examples.test.js`（ADR-003 例 1〜3）と `tests/debugger.test.js`。

```c
Point m = mid(p, q);    // mid の中を進めている間、main の変数に m は出ない。mid が値を返してから m が出る
printf("%d %d\n", f(1), f(2));   // f(1) が先に呼ばれる（gcc は f(2) が先）
switch (k) {
    case 1: ...
    case 2: ...         // 「人」の単位で進めると、当てはまった case の行で止まる
}
```

## 決定

### AST（`src/engine/parse.js`）

| C | ノード型 | C のための追加のフィールド |
|---|---|---|
| 関数の定義 | `FunctionDeclaration`（`params` は `Identifier`） | `ctype`（関数の型）・`returnType`・`bodyEnd` |
| 関数の宣言（プロトタイプ） | `FunctionPrototypes`（新しい型。実行しない） | |
| 変数の宣言 | `VariableDeclaration`（`declarations` は `VariableDeclarator`） | `ctype`（型のオブジェクト）・`global`・`static` |
| 初期化子 `{1, 2}`・`{.x = 1}` | `ArrayExpression`（`initList: true`） | 要素の `designator` |
| `if`・`while`・`do`／`while`・`for`・`switch`・`break`・`continue`・`return` | ESTree と同じ | `switch` の `case` は `SwitchCase`（`head` にラベルの位置、`test.constValue`） |
| `a[i]`・`s.x`・`p->x` | `MemberExpression`（`[]` は `computed`、`->` は `arrow: true`） | 静的な検査が `field`（位置・型）を付ける |
| `*p`・`&x` | `UnaryExpression`（`operator: '*' \| '&'`） | |
| `(int)x` | **`CastExpression`**（新しい型。Java 版と同じ名前） | `targetType` |
| `sizeof x`・`sizeof(int)` | **`SizeofExpression`**（新しい型） | `argument` か `argType` |
| `&&`・`\|\|` | `LogicalExpression` | |
| `,` | `SequenceExpression` | |
| リテラル | `Literal` | `ctype`。文字列は `isString`（値はバイトの列）、文字は `isChar`（値は `int`） |

- 静的な検査（`check.js`）が、すべての式に型（`ctype`）を付ける。評価器は、その型で演算を決める
- `end`（評価中の式のオレンジの範囲）は式にだけ付け、文には付けない

### トレース（`src/engine/interpreter.js`・`c-debugger.js`）

| 決めたこと | 内容 |
|---|---|
| `main` をフレームに | Java 版と同じ。グローバル変数の初期化は `main` の前（フレームの外）に記録する。最後の時点では `main` が終わっていて、変数のビューは空になる（Java 版と同じく、意図した見せ方） |
| 呼び出し先のイベント | `f(…)` の `f` を、引数より先に呼び出しの最初の子として記録する。値は、自分の関数なら `{ __type__: 'JSFunction', name, params }`、標準ライブラリの関数なら JS の関数。置換のビューがそのまま使える |
| `CaseMatch` | `switch` の当てはまった `case`（ラベルの位置）。Java 版と同じ名前・同じ形 |
| **宣言は、初期化子を評価してから変数を作る** | `Point m = mid(p, q);` の `m` は、`mid` の中では見えず、値が決まってから現れる。初期化の途中の値（0 で埋めた構造体など）を見せない。本物（gdb）でも、構造体の戻り値は変数に直接書かれ、途中の値は見えない |
| **関数の引数は左から順に評価する** | C では順序が決まっていない（未規定）。gcc（x86-64）は右から評価するが、読む順のほうが分かりやすいので左からにする。順序で結果が変わるプログラムは、本物との比較のテストに入れない（`printf(…, f(1), f(2))` の形は、呼び出しを別の行に分ける） |
| 配列の値 | 配列の変数を式で使うと、評価器では先頭の要素へのポインタになるが、**トレースには配列そのものを記録する**（式評価のビューで `bubble_sort({5, 3, 8, 1, 2}, 5)` と見える） |
| `exit()` | 各ノードの記録を閉じてから抜ける（トレースの enter と exit の対がそろう） |
| フレームの `varTypes` | 変数名 → 型の書き方（`int`・`int *`・`int [3]`・`struct Node *`）。コールスタック・メモリのビューが変数名の前に表示する |

ノードの分類（`C_NODE_CATEGORIES`）：

```js
stopOnExit: ['VariableDeclaration', 'AssignmentExpression', 'UpdateExpression', 'ReturnStatement', 'CaseMatch'],
call:       ['CallExpression'],
block:      ['BlockStatement'],
branch:     ['IfStatement', 'ConditionalExpression'],
condLoop:   ['WhileStatement', 'DoWhileStatement'],
forLoop:    ['ForStatement'],
forInit:    ['VariableDeclaration'],
exprStmt:   ['ExpressionStatement'],
```

## 影響

- 制御フローのビューは、C の関数がプログラムの直下にあるので、JS と同じ扱いでそのまま描けた（Java 版で要った `classMethods` は要らない）
- 関数へのポインタ・`qsort` の比べる関数（Phase 5 の前に検討）では、Java 版のラムダ式と同じ問題（本体の最初のノードが呼び出しだと「人」のステップで止まらない。JavaVisualizer の ADR-010）が起きる。Java 版と同じく、このリポジトリで直す（エンジンの記録の形で）見込み
