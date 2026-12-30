/**
 * adr-examples.test.js — ADR の「利用者に見える例」（docs/adr/ADR-001〜005）
 *
 * 例は実装用語なしで ADR に書き、同じ例をここでテストにする（テスト名に ADR 番号）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CDebugger, runC, leakNotice } from '../src/engine/c-debugger.js';
import { cValueModel as vm, createCProfile } from '../src/lang/c.js';
import { createCppProfile } from '../src/lang/cpp.js';

const prog = (body, pre = '') => `#include <stdio.h>\n#include <stdlib.h>\n${pre}\nint main(void) {\n${body}\n    return 0;\n}\n`;
const stdout = (src) => Buffer.from(runC(src).stdout).toString();
/** humanStep で止まった各時点の、main の変数の書き方 */
function stopsWithVars(src) {
  const dbg = new CDebugger(src);
  const out = [];
  while (!dbg.humanStep().done) {
    const e = dbg.getCurrentEvent();
    const vars = e.frameEnvs.at(-1) ?? {};
    out.push({ line: e.loc.line, fn: e.callStack.at(-1)?.name, vars: Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, vm.literal(v)])) });
  }
  return out;
}
const runError = (src) => { try { runC(src); } catch (e) { return e; } assert.fail('止まらなかった'); };

test('ADR-001 例 1：*p = 1 は「p が指す先に 1 を入れる」と読む（@lezer/cpp の木の読み方ではない）', () => {
  assert.equal(stdout(prog('    int x = 0;\n    int *p = &x;\n    *p = 1;\n    printf("%d\\n", x);')), '1\n');
});

test('ADR-001 例 2：(double)a / b は小数の割り算、sizeof a / sizeof a[0] は要素の数', () => {
  assert.equal(stdout(prog('    int a = 7, b = 2;\n    printf("%.1f\\n", (double)a / b);\n    int arr[5];\n    printf("%zu\\n", sizeof arr / sizeof arr[0]);')), '3.5\n5\n');
});

test('ADR-001 例 3：C では new・class を変数名にできる', () => {
  assert.equal(stdout(prog('    int new = 2, class = 3;\n    printf("%d\\n", new * class);')), '6\n');
});

test('ADR-002 例 1：宣言しただけの変数は ? と表示され、読むと説明して止まる', () => {
  const stops = stopsWithVars(prog('    int y;\n    int z = 1;'));
  assert.equal(stops.find(s => s.line === 6).vars.y, '?');
  const e = runError(prog('    int y;\n    int z = 1;\n    z = y + 1;'));
  assert.match(e.message, /実行時エラー（7行目）: 値を入れていない変数 y を読みました/);
});

test('ADR-002 例 2：char の配列は 1 文字ずつ、最後の \\0 まで表示される', () => {
  const dbg = new CDebugger(prog('    char s[] = "hi";\n    int n = 0;'));
  const ev = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  assert.deepEqual(vm.entries(ev.frameEnvs.at(-1).s).map(([, c]) => vm.literal(c)), ["'h'", "'i'", "'\\0'"]);
});

test('ADR-002 例 3：int *p = &x; *p = 5; のあと x は 5。p は &x と表示される', () => {
  const stops = stopsWithVars(prog('    int x = 1;\n    int *p = &x;\n    *p = 5;'));
  const last = stops.at(-1).vars;
  assert.deepEqual([last.x, last.p], ['5', '&x']);
});

test('ADR-002 例 4：sizeof は本物（64 ビットの Linux の gcc）と同じ', () => {
  assert.equal(stdout(prog('    printf("%zu %zu %zu %zu\\n", sizeof(int), sizeof(long), sizeof(int *), sizeof(struct S));', 'struct S { char c; int i; double d; };')), '4 8 8 16\n');
});

test('ADR-002 例 5：free したあとの領域は (freed) と表示される', () => {
  const dbg = new CDebugger(prog('    int *p = malloc(sizeof(int));\n    *p = 3;\n    free(p);\n    int z = 0;'));
  const ev = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  const box = vm.pointer(ev.frameEnvs.at(-1).p).target;
  assert.match(vm.label(box), /\(freed\)$/);
});

test('ADR-003 例 1：Point m = mid(p, q); の m は、mid が値を返してから表示される', () => {
  const src = prog('    Point p = {0, 0}, q = {4, 2};\n    Point m = mid(p, q);', 'typedef struct { int x; int y; } Point;\nPoint mid(Point a, Point b) {\n    Point r = {(a.x + b.x) / 2, (a.y + b.y) / 2};\n    return r;\n}');
  const dbg = new CDebugger(src);
  const inMid = dbg.trace.filter(e => e.callStack.at(-1)?.name === 'mid');
  assert.ok(inMid.length > 0);
  for (const e of inMid) assert.equal('m' in (e.frameEnvs[0] ?? {}), false);
  const stops = stopsWithVars(src);
  assert.equal(stops.find(s => s.fn === 'main' && 'm' in s.vars)?.line, 10);
});

test('ADR-003 例 2：関数の引数は左から順に評価する（gcc は右から。順序に頼るプログラムは書かない）', () => {
  assert.equal(stdout(prog('    printf("%d %d\\n", f(1), f(2));', 'int f(int n) {\n    printf("f(%d) ", n);\n    return n;\n}')), 'f(1) f(2) 1 2\n');
});

test('ADR-003 例 3：switch は当てはまった case の行で止まる', () => {
  const stops = stopsWithVars(prog('    int k = 2;\n    switch (k) {\n        case 1:\n            k = 10;\n            break;\n        case 2:\n            k = 20;\n            break;\n    }'));
  assert.deepEqual(stops.map(s => s.line).slice(0, 3), [5, 10, 11]);
});

const syntaxError = (src) => { try { runC(src); } catch (e) { return e; } assert.fail('止まらなかった'); };

test('ADR-001 例 4：後ろの誤りのせいで、前の正しい宣言を誤りとしない（for のかっこの閉じ忘れは、その行で知らせる）', () => {
  const e = syntaxError(prog('    int i = 0, x = 1;\n    for (i = 0; i < 3; i++ {\n        x++;\n    }'));
  assert.equal(e.message, '構文エラー（6行目）: 「)」が必要です（for のかっこが閉じていません）');
});

test('ADR-001 例 5：if の条件の「(」の忘れ', () => {
  const e = syntaxError(prog('    int x = 1;\n    if x > 0) {\n        x = 2;\n    }'));
  assert.equal(e.message, '構文エラー（6行目）: if のあとには「(」が必要です（if (条件) の形にします）');
});

test('ADR-001 例 6：case の「:」の忘れは、gcc と同じく次の行の位置で知らせる', () => {
  const e = syntaxError(prog('    int x = 1;\n    switch (x) {\n    case 1\n        break;\n    }'));
  assert.equal(e.message, '構文エラー（8行目）: case の値のあとに「:」が必要です');
});

test('ADR-002 例 6：memset で配列を 0 で埋める・各バイトを 1 にする（本物と同じ値）', () => {
  const src = '#include <stdio.h>\n#include <string.h>\nint main(void) {\n    int a[5];\n    memset(a, 0, sizeof(a));\n    printf("%d %d\\n", a[0], a[4]);\n    memset(a, 1, sizeof(a));\n    printf("%d\\n", a[2]);\n    return 0;\n}\n';
  assert.equal(stdout(src), '0 0\n16843009\n');
});

test('ADR-002 例 7：memcpy の写す元と先が重なると止めて memmove を勧める', () => {
  const e = runError('#include <string.h>\nint main(void) {\n    int a[4] = {1, 2, 3, 4};\n    memcpy(a + 1, a, 3 * sizeof(int));\n    return 0;\n}\n');
  assert.match(e.message, /^実行時エラー（4行目）: memcpy の写す元と写す先が重なっています（重なるときの結果は決まりません。memmove を使います）/);
});

test('ADR-002 例 8：0.0 / 0.0 の NaN は -nan と表示する（x86 の gcc と同じ）', () => {
  assert.equal(stdout(prog('    double z = 0.0;\n    printf("%f\\n", z / z);')), '-nan\n');
});

test('ADR-002 例 9：関数の中の static の変数は、呼び出しをまたいで値が残り、宣言の行では止まらない', () => {
  const src = '#include <stdio.h>\nint next_id(void) {\n    static int count = 0;\n    count++;\n    return count;\n}\nint main(void) {\n    int a = next_id();\n    int b = next_id();\n    printf("%d %d\\n", a, b);\n    return 0;\n}\n';
  assert.equal(stdout(src), '1 2\n');
  const stops = stopsWithVars(src).filter(s => s.fn === 'next_id');
  assert.ok(!stops.some(s => s.line === 3), '宣言の行（3 行目）で止まった');
  // 4 行目では、文の前と count++ のあとで止まる。2 回目の呼び出しは、前の呼び出しの値 1 から始まる
  assert.deepEqual(stops.filter(s => s.line === 4).map(s => s.vars.count), ['0', '1', '1', '2']);
  assert.ok(stopsWithVars(src)[0].fn === 'main', '最初の止まる所が main でない（static の初期化で止まった）');
});

test('ADR-004 例 1：配列の範囲の外は、その行で説明して止まる（それまでの出力は残る）', () => {
  const e = runError(prog('    int a[3] = {1, 2, 3};\n    printf("start\\n");\n    a[3] = 4;'));
  assert.match(e.message, /^実行時エラー（7行目）: 配列 a の範囲の外（添字 3）を書き込もうとしました。添字は 0 から 2 までです/);
  assert.equal(Buffer.from(e.stdout).toString(), 'start\n');
});

test('ADR-004 例 2：int のあふれは説明して止まる', () => {
  const e = runError(prog('    int x = 2147483647;\n    x = x + 1;'));
  assert.match(e.message, /int の計算があふれました（2147483647 \+ 1 は int の範囲/);
});

test('ADR-004 例 3：free した領域を使うと説明して止まる', () => {
  const e = runError(prog('    int *p = malloc(sizeof(int));\n    free(p);\n    *p = 1;'));
  assert.match(e.message, /free で解放した領域を書き換えようとしました/);
});

test('ADR-004 例 4：コンパイルエラーは、英語表示では gcc と同じ文面', () => {
  const e = runError(prog('    int x = 1;\n    printf("%d\\n", y);'));
  assert.equal(e.gcc, "'y' undeclared (first use in this function)");
});

test('ADR-004 例 5：printf の書式に合わない値（%d に小数）は、実行の前に止めて直し方を示す', () => {
  const e = runError(prog('    double d = 1.5;\n    printf("%d\\n", d);'));
  assert.equal(e.name, 'CompileError');
  assert.match(e.message, /^コンパイルエラー（6行目）: printf の %d には int の値を渡します（書式のあとの 1 つ目の値は double です）。小数を表示するには %f を使います$/);
  assert.equal(e.gcc, "format '%d' expects argument of type 'int', but argument 2 has type 'double'");
});

test('ADR-004 例 6：scanf の & の書き忘れは、実行の前に止めて & を付けるよう示す', () => {
  const e = runError(prog('    int n = 0;\n    scanf("%d", n);'));
  assert.match(e.message, /^コンパイルエラー（6行目）: scanf の %d には、値を入れる int の変数のアドレスを渡します。&n のように、変数の名前の前に & を付けます$/);
});

test('ADR-004 例 7：指す先の型が違うポインタの代入は止める', () => {
  const e = runError(prog("    char c = 'a';\n    int *p = &c;"));
  assert.match(e.message, /^コンパイルエラー（6行目）: char \* の値を int \* に初期化はできません（指す先の型が違います）$/);
  assert.equal(e.gcc, "initialization of 'int *' from incompatible pointer type 'char *'");
});

test('ADR-004 例 8：文字列を == で比べると止めて strcmp を勧める', () => {
  const e = runError(prog('    char s[] = "ab";\n    if (s == "ab") {\n        printf("eq\\n");\n    }'));
  assert.match(e.message, /^コンパイルエラー（6行目）: 文字列を == で比べると、中身ではなく置き場所（アドレス）を比べます。中身を比べるには strcmp を使います/);
});

test('ADR-004 例 9：意味の決まっている書き方は、gcc が警告しても止めない（if (x = 1)・使わない変数）', () => {
  assert.equal(stdout(prog('    int x = 0;\n    int unused;\n    if (x = 1) {\n        printf("one\\n");\n    }')), 'one\n');
});

test('ADR-004 例 10：大きさが定数でない配列（int a[n]）は「まだ対応していません」と知らせる', () => {
  const e = runError(prog('    int n = 3;\n    int a[n];'));
  assert.match(e.message, /^構文エラー（6行目）: 可変長の配列（大きさが定数でない配列。int a\[n\] など） はまだ対応していません$/);
});

test('ADR-004 例 11：まだ対応していない標準ライブラリの関数は「宣言されていません」でなく「まだ対応していません」', () => {
  // qsort は Phase 6a で対応した（ADR-010）。同じく関数へのポインタを受け取る atexit で確かめる
  const e = runError('#include <stdlib.h>\nvoid bye(void) {\n}\nint main(void) {\n    atexit(bye);\n    return 0;\n}\n');
  assert.equal(e.message, 'コンパイルエラー（5行目）: atexit は C にはありますが、このツールはまだ対応していません');
  assert.equal(e.unsupported, true);
});

test('ADR-005 例 1：ポインタは指す先を C の式で書き（&x・&a[2]・&s.x）、メモリのビューは指す先へ矢印を引く', () => {
  const dbg = new CDebugger(prog('    int x = 1;\n    int a[4] = {0};\n    struct P s = {1, 2};\n    int *px = &x;\n    int *pa = &a[2];\n    int *ps = &s.y;\n    int z = 0;', 'struct P { int x; int y; };'));
  const v = dbg.trace.filter(e => e.callStack.length === 1).at(-1).frameEnvs.at(-1);
  assert.deepEqual([vm.literal(v.px), vm.literal(v.pa), vm.literal(v.ps)], ['&x', '&a[2]', '&s.y']);
  assert.deepEqual(vm.pointer(v.px), { variable: 'x', frame: 1 });   // 変数の行へ
  assert.deepEqual(vm.pointer(v.pa), { target: v.a, key: 2 });         // 配列 a の 2 番のマスへ
  assert.deepEqual(vm.pointer(v.ps), { target: v.s, key: 'y' });       // 構造体 s の y のマスへ
});

test('ADR-005 例 2：関数の配列・構造体はフレームの中に、malloc の領域と文字列リテラルはヒープの側に描く', () => {
  const dbg = new CDebugger(prog('    int a[2] = {1, 2};\n    int *h = malloc(sizeof(int) * 2);\n    char *s = "hi";\n    int z = 0;'));
  const v = dbg.trace.filter(e => e.callStack.length === 1).at(-1).frameEnvs.at(-1);
  assert.equal(vm.inFrame(v.a), true);
  assert.equal(vm.inFrame(vm.pointer(v.h).target), false);
  assert.equal(vm.label(vm.pointer(v.s).target), 'string literal char [3]');
});

test('ADR-005 例 3：2 次元配列の行・構造体の中の配列は、外の箱の中に描く', () => {
  const dbg = new CDebugger(prog('    int m[2][2] = {{1, 2}, {3, 4}};\n    int z = 0;'));
  const v = dbg.trace.filter(e => e.callStack.length === 1).at(-1).frameEnvs.at(-1);
  assert.equal(vm.embedded(v.m[0]), true);
});

test('ADR-005 例 4：free した領域・終わった関数の配列は、薄く描く（(freed)・(dead)）', () => {
  const dbg = new CDebugger(prog('    int *p = malloc(sizeof(int));\n    free(p);\n    int *q = f();\n    int z = 0;', 'int *f(void) {\n    int a[2] = {1, 2};\n    return a;\n}'));
  const v = dbg.trace.filter(e => e.callStack.length === 1).at(-1).frameEnvs.at(-1);
  assert.equal(vm.stale(vm.pointer(v.p).target), true);
  assert.equal(vm.stale(vm.pointer(v.q).target), true);
  assert.match(vm.label(vm.pointer(v.q).target), /\(dead\)$/);
});

// ── ADR-006（Phase 3：C の値の見せ方の仕上げ） ──

/** 式の中のノード（行 line・列 col から始まる nodeType）の、抜けたときの値の書き方の列 */
function exitLiterals(src, line, nodeType, col) {
  const dbg = new CDebugger(src);
  return dbg.trace.filter(e => e.phase === 'exit' && e.nodeType === nodeType && e.loc.line === line && (col === undefined || e.loc.column === col)).map(e => vm.literal(e.value));
}
const BUBBLE = '#include <stdio.h>\nvoid set(int arr[], int j) {\n    arr[j + 1] = 9;\n}\nint main(void) {\n    int arr[3] = {1, 2, 3};\n    set(arr, 0);\n    printf("%d\\n", arr[1]);\n    return 0;\n}\n';

test('ADR-006 例 1：式の中で、後置の演算子の左のポインタはかっこを付けて書く（(&arr[0])[1]）', () => {
  assert.deepEqual(exitLiterals(BUBBLE, 3, 'Identifier', 5), ['(&arr[0])']);
  // 変数のビュー（式の外）ではかっこを付けない
  const dbg = new CDebugger(BUBBLE);
  const inSet = dbg.trace.find(e => e.callStack.at(-1)?.name === 'set' && e.frameEnvs.at(-1)?.arr);
  assert.equal(vm.literal(inSet.frameEnvs.at(-1).arr), '&arr[0]');
});

test('ADR-006 例 2：配列を関数に渡す式では、先頭の要素へのポインタが渡ると見せる（&arr[0]）', () => {
  assert.deepEqual(exitLiterals(BUBBLE, 7, 'Identifier', 9), ['&arr[0]']);
  // 添字の左では配列のまま（画面は {1, 9, 3} と書く）
  const dbg = new CDebugger(BUBBLE);
  const ev = dbg.trace.filter(e => e.phase === 'exit' && e.nodeType === 'Identifier' && e.loc.line === 8 && e.loc.column === 20);
  assert.deepEqual(ev.map(e => vm.kind(e.value)), ['sequence']);
});

test('ADR-006 例 3：2 次元配列のちょうど 1 つ先は &m[1][3] と書く', () => {
  const v = stopsWithVars(prog('    int m[2][3] = {{1, 2, 3}, {4, 5, 6}};\n    int a[3] = {7, 8, 9};\n    int *end = &m[1][3];\n    int *e2 = a + 3;')).at(-1).vars;
  assert.equal(v.end, '&m[1][3]');
  assert.equal(v.e2, '&a[3]');
});

test('ADR-006 例 4：static の変数は、型の欄に static を付ける', () => {
  const src = '#include <stdio.h>\nint next_id(void) {\n    static int count = 0;\n    count++;\n    return count;\n}\nint main(void) {\n    printf("%d\\n", next_id());\n    return 0;\n}\n';
  const dbg = new CDebugger(src);
  const ev = dbg.trace.find(e => e.callStack.at(-1)?.name === 'next_id');
  assert.equal(createCProfile({}).varType('count', ev.callStack.at(-1), ev.callStack), 'static int');
});

test('ADR-006 例 5：free しないで終わると、コンソールの最後に注意の行を足す（画面の言語で。本物の出力とは別）', () => {
  const src = '#include <stdio.h>\n#include <stdlib.h>\nint main(void) {\n    int *p = malloc(3 * sizeof(int));\n    p[0] = 1;\n    printf("%d\\n", p[0]);\n    return 0;\n}\n';
  const ja = new CDebugger(src, { noticeLang: 'ja' });
  const last = ja.consoleLogs.at(-1);
  assert.equal(last.level, 'warn');
  assert.equal(last.text, '⚠ free していない領域が 1 つあります（合わせて 12 バイト）：4 行目の malloc で確保した int [3]。使い終わった領域は free で解放します');
  assert.equal(new CDebugger(src, { noticeLang: 'en' }).consoleLogs.at(-1).text, 'warning: memory leak: 12 bytes in 1 block was not freed (int [3] allocated at line 4)');
  assert.equal(stdout(src), '1\n');   // 本物の出力には入らない
  assert.equal(new CDebugger(src).consoleLogs.filter(l => l.level === 'warn').length, 0);   // 言語を渡さなければ知らせない（テスト・比較）
});

test('ADR-006 例 6：終わった時点の最後のイベントに、解放し忘れた箱（not freed）を持たせる。箱の中のポインタは複製どうしを指す', () => {
  const src = '#include <stdlib.h>\ntypedef struct Node { int v; struct Node *next; } Node;\nint main(void) {\n    Node *head = NULL;\n    for (int i = 1; i <= 3; i++) {\n        Node *n = malloc(sizeof(Node));\n        n->v = i;\n        n->next = head;\n        head = n;\n    }\n    int *arr = malloc(4 * sizeof(int));\n    free(arr);\n    return 0;\n}\n';
  const dbg = new CDebugger(src);
  const leaked = vm.unreachable(dbg.trace.at(-1));
  assert.equal(leaked.length, 3);
  assert.deepEqual(leaked.map(b => vm.label(b)), Array(3).fill('malloc Node (not freed)'));
  assert.ok(leaked.every(b => vm.leaked(b)));
  assert.equal(vm.pointer(leaked[2].fields.next).target, leaked[1]);   // 3 つ目の next は 2 つ目の箱
  assert.deepEqual(vm.unreachable(dbg.trace.at(-2)), []);                // 終わる前のイベントは持たない
});

// ── ADR-007（注意） ──

const noticeLines = (src, lang = 'ja') => new CDebugger(src, { noticeLang: lang }).consoleLogs.filter(l => l.level === 'warn').map(l => l.text);

test('ADR-007 例 1：if の条件の = は、止めずに注意としてコンソールの最初に見せる（本物と同じく実行する）', () => {
  const src = prog('    int x = 0;\n    if (x = 1) {\n        printf("one\\n");\n    }\n    printf("%d\\n", x);');
  assert.deepEqual(noticeLines(src), ['⚠ 注意（6行目）: if の条件で = を使っています。比べるなら == です（代入した値で調べるつもりなら、((x = …)) のようにかっこを 2 重にします）']);
  assert.deepEqual(noticeLines(src, 'en'), ['warning (line 6): suggest parentheses around assignment used as truth value']);
  assert.equal(stdout(src), 'one\n1\n');
});

test('ADR-007 例 2：if (…); と、字下げだけで本体にしたつもりの文', () => {
  const src = prog('    int x = 0;\n    if (x > 1);\n        printf("c\\n");\n    if (x > 1)\n        printf("a\\n");\n        printf("b\\n");');
  assert.deepEqual(noticeLines(src), [
    '⚠ 注意（6行目）: if (…) のすぐあとの「;」が本体です。次の文は、条件に関係なく実行されます',
    '⚠ 注意（8行目）: if の本体は次の 1 文だけです。字下げされた次の文は、条件に関係なく実行されます（2 文以上を本体にするなら { } で囲みます）',
  ]);
  assert.equal(stdout(src), 'c\nb\n');
});

test('ADR-007 例 3：使わない変数', () => {
  assert.deepEqual(noticeLines(prog('    int unused = 1;')), ['⚠ 注意（5行目）: 変数 unused は使われていません']);
});

// ── ADR-008：配列のビューで、ポインタの指す配列を見せる（言語プロファイルの arrayView・sameArray。画面は tests/ui-arrays.test.js） ──

/** 最後の文（int end）の直前で、名前 name の変数の値（いちばん内側のスコープから探す） */
function valueAtEnd(src, name) {
  const { trace } = runC(src);
  let v;
  for (const ev of trace) {
    const sc = ev.env?.find(s => s && Object.hasOwn(s, name));
    if (sc && Object.hasOwn(sc, 'end') === false) v = sc[name];
  }
  return v;
}
const endProg = (body, pre = '') => prog(`${body}\n    int end = 0;\n    (void)end;`, pre);

test('ADR-008 例 1：int *a = malloc(…) の a は、malloc の領域の 0 番の位置。free したあとは配列として見せない', () => {
  const a = valueAtEnd(endProg('    int *a = malloc(sizeof(int) * 3);\n    a[0] = 5;'), 'a');
  const pos = vm.arrayView(a);
  assert.equal(pos.index, 0);
  assert.equal(pos.array.length, 3);
  assert.equal(pos.array[0], 5);
  assert.equal(vm.arrayView(valueAtEnd(endProg('    int *a = malloc(sizeof(int) * 3);\n    free(a);'), 'a')), null);
});

test('ADR-008 例 2・3：引数 int arr[] は 0 番、p = a + 2 は 2 番の位置。同じ箱は複製をまたいで sameArray', () => {
  const src = endProg('    int a[4] = {10, 20, 30, 40};\n    int b[4] = {0};\n    int *p = a;\n    p = p + 2;');
  const p = valueAtEnd(src, 'p'), a = valueAtEnd(src, 'a'), b = valueAtEnd(src, 'b');
  assert.equal(vm.arrayView(p).index, 2);
  assert.notEqual(vm.arrayView(p).array, a);   // トレースの複製なので、JS のオブジェクトとしては別
  assert.equal(vm.sameArray(vm.arrayView(p).array, a), true);
  assert.equal(vm.sameArray(vm.arrayView(p).array, b), false);
  // 配列を受け取る関数の引数（int arr[]）は、呼び出し元の配列の 0 番の位置
  const arr = valueAtEnd(prog('    int m[3] = {1, 2, 3};\n    f(m);', 'void f(int arr[]) {\n    int end = 0;\n    (void)end;\n}'), 'arr');
  assert.equal(vm.arrayView(arr).index, 0);
  assert.equal(vm.arrayView(arr).array.length, 3);
  assert.equal(vm.arrayView(a), null);   // 配列そのものは arrayView の対象でない（画面がそのまま配列として描く）
});

test('ADR-008 例 5：変数・構造体を指すポインタ、配列の 1 つ先、NULL は配列の中の位置ではない', () => {
  const pre = 'struct P { int x; int y; };';
  const src = endProg('    int x = 1;\n    int *px = &x;\n    struct P *s = malloc(sizeof(struct P));\n    int a[2] = {1, 2};\n    int *e = a + 2;\n    int *n = NULL;\n    free(s);', pre);
  for (const name of ['px', 's', 'e', 'n']) assert.equal(vm.arrayView(valueAtEnd(src, name)), null, name);
});

// ── ADR-009：C++ を同じ評価器に足す（5a の前半：参照・多重定義・new/delete） ──

const cppProg = (body, pre = '') => `#include <iostream>\n#include <cstdlib>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    int end = 0;\n    return end;\n}\n`;
const cppOut = (src) => Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString();
const cppError = (src) => { try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };

test('ADR-009 例 1：int &r = x; の r は x の別の名前。参照の引数は呼び出し元の変数を書き換える。式の結果には結び付けられない', () => {
  assert.equal(cppOut(cppProg('    int x = 1;\n    int &r = x;\n    r = 10;\n    inc(x);\n    cout << x << endl;', 'void inc(int &a) {\n    a++;\n}')), '11\n');
  // 変数のビュー：r の値は、その時点の x の値。型は int &
  const dbg = new CDebugger(cppProg('    int x = 1;\n    int &r = x;\n    r = 10;'), { lang: 'cpp' });
  const ev = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  const r = ev.frameEnvs.at(-1).r;
  assert.equal(vm.literal(r), '10');
  assert.equal(ev.callStack.at(-1).varTypes.r, 'int &');
  const e = cppError(cppProg('    int x = 1;\n    inc(x + 1);', 'void inc(int &a) {\n    a++;\n}'));
  assert.equal(e.gcc, "cannot bind non-const lvalue reference of type 'int&' to an rvalue of type 'int'");
});

test('ADR-009 例 2：多重定義は引数の型で選ぶ。決まらないときは止める', () => {
  const pre = 'void show(int x) {\n    cout << "int" << endl;\n}\nvoid show(double x) {\n    cout << "double" << endl;\n}\nvoid show(char c) {\n    cout << "char" << endl;\n}';
  assert.equal(cppOut(cppProg("    show(1);\n    show(2.5);\n    show('z');", pre)), 'int\ndouble\nchar\n');
  assert.equal(cppError(cppProg('    long n = 5;\n    show(n);', pre)).gcc, "call of overloaded 'show(long int&)' is ambiguous");
});

test('ADR-009 例 3：new[] の箱はヒープの側に「new[] int [3]」。new[] を delete で解放すると止める。解放し忘れは delete で、と知らせる', () => {
  const dbg = new CDebugger(cppProg('    int *a = new int[3];\n    a[0] = 1;'), { lang: 'cpp', noticeLang: 'ja' });
  const ev = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  assert.equal(vm.label(vm.pointer(ev.frameEnvs.at(-1).a).target), 'new[] int [3]');
  assert.match(dbg.consoleLogs.at(-1).text, /delete していない領域/);
  const e = cppError(cppProg('    int *a = new int[3];\n    delete a;'));
  assert.equal(e.cause.kind, 'bad-free');
  assert.match(e.cause.english, /alloc-dealloc-mismatch \(operator new\[\] vs operator delete\)/);
});

test('ADR-009 例 4：C++ では void * を暗黙に別のポインタにできない', () => {
  assert.equal(cppError(cppProg('    int *p = malloc(sizeof(int));\n    free(p);')).gcc, "invalid conversion from 'void*' to 'int*' [-fpermissive]");
});

test('ADR-009 例 5：std::string は値。写したものを変えても元は変わらない。ビューでは "…" と書く', () => {
  assert.equal(cppOut(cppProg('    string s = "banana";\n    string t = s;\n    t[0] = \'B\';\n    cout << s << " " << t << " " << s.size() << " " << s.find(\'z\') << endl;')),
    'banana Banana 6 18446744073709551615\n');
  const dbg = new CDebugger(cppProg('    string s = "banana";\n    string t = s;\n    t[0] = \'B\';'), { lang: 'cpp' });
  const env = dbg.trace.filter(e => e.callStack.length === 1).at(-1).frameEnvs.at(-1);
  assert.equal(vm.literal(env.s), '"banana"');
  assert.equal(vm.literal(env.t), '"Banana"');
  assert.equal(cppError(cppProg('    string s = "abc";\n    s[10] = \'x\';')).cause.kind, 'out-of-bounds');
});

test('ADR-009 例 6：範囲 for は各回の変数への代入（LoopBinding）で止まる。参照の変数は要素そのもの', () => {
  const src = cppProg('    int a[3] = {1, 2, 3};\n    for (int &v : a) {\n        v *= 2;\n    }\n    cout << a[0] << a[1] << a[2] << endl;');
  assert.equal(cppOut(src), '246\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const bindings = dbg.trace.filter(e => e.nodeType === 'LoopBinding' && e.phase === 'exit');
  assert.deepEqual(bindings.map(e => e.value), [1, 2, 3]);
});

test('ADR-009 例 7：メンバー関数の中の this は呼んだオブジェクトを指す。private のフィールドはクラスの外から使えない', () => {
  const pre = 'class Account {\n    int balance;\npublic:\n    Account(int b) : balance(b) {}\n    void deposit(int x) {\n        balance += x;\n    }\n    int get() {\n        return balance;\n    }\n};';
  assert.equal(cppOut(cppProg('    Account a(100);\n    a.deposit(50);\n    cout << a.get() << endl;', pre)), '150\n');
  const dbg = new CDebugger(cppProg('    Account a(100);\n    a.deposit(50);', pre), { lang: 'cpp' });
  const inDeposit = dbg.trace.find(e => e.callStack.at(-1)?.name === 'Account::deposit');
  const frame = inDeposit.callStack.at(-1);
  assert.equal(frame.varTypes.this, 'Account *');
  assert.equal(vm.literal(inDeposit.frameEnvs.at(-1).this), '&a');
  assert.equal(cppError(cppProg('    Account a(1);\n    a.balance = 0;', pre)).gcc, "'int Account::balance' is private within this context");
});

test('ADR-009 例 8：デストラクタはブロックの終わりに作った逆の順、一時的なオブジェクトは文の終わり、返すローカルは写さない', () => {
  const pre = 'class Tracer {\n    string name;\npublic:\n    Tracer(string n) : name(n) {}\n    ~Tracer() {\n        cout << "~" << name << endl;\n    }\n    string get() const {\n        return name;\n    }\n};\nTracer make(string n) {\n    Tracer t(n);\n    return t;\n}';
  assert.equal(cppOut(cppProg('    {\n        Tracer b("b");\n        Tracer c("c");\n    }\n    cout << Tracer("t").get() << endl;\n    Tracer m = make("m");\n    cout << "end" << endl;', pre)),
    '~c\n~b\nt\n~t\nend\n~m\n');
});

test('ADR-009 例 9：vector は配列タブの配列。参照の引数も同じ箱。範囲の外は止める', () => {
  const pre = '#include <vector>\n#include <algorithm>\nint sum(const vector<int> &w) {\n    int s = 0;\n    for (int x : w) {\n        s += x;\n    }\n    return s;\n}';
  assert.equal(cppOut(cppProg('    vector<int> v = {5, 3, 8};\n    v.push_back(1);\n    sort(v.begin(), v.end());\n    cout << v[0] << v[3] << sum(v) << endl;', pre)), '1817\n');
  const dbg = new CDebugger(cppProg('    vector<int> v = {5, 3, 8};\n    int t = sum(v);', pre), { lang: 'cpp' });
  const inSum = dbg.trace.find(e => e.callStack.at(-1)?.name === 'sum');
  const w = inSum.frameEnvs.at(-1).w;
  const v = inSum.frameEnvs[0].v;
  assert.equal(vm.sameArray(vm.arrayView(w).array, v), true);
  assert.equal(vm.kind(v), 'sequence');
  assert.equal(cppError(cppProg('    vector<int> v = {1};\n    v[5] = 1;', '#include <vector>')).cause.kind, 'out-of-bounds');
});

test('ADR-009 例 10：map はキー → 値のマス。auto &p は要素のマスへの矢印、型は pair<string, int> &', () => {
  const src = cppProg('    map<string, int> count;\n    count["cat"] = 2;\n    for (auto &p : count) {\n        p.second++;\n    }', '#include <map>');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const ev = dbg.trace.find(e => e.nodeType === 'LoopBinding' && e.phase === 'exit');
  const env = ev.frameEnvs.at(-1);
  assert.equal(vm.kind(env.count), 'mapping');
  assert.deepEqual(vm.entries(env.count).map(([k, x]) => [k, x]), [['"cat"', 2]]);
  assert.deepEqual(vm.pointer(env.p), { target: env.count, key: '"cat"' });
  assert.equal(ev.callStack.at(-1).varTypes.p, 'pair<string, int> &');
});

test('ADR-009 例 11：例外はデストラクタを呼びながら抜け、合う catch で捕まえる（CatchBinding）。what() は libstdc++ と同じ', () => {
  const pre = '#include <vector>\n#include <stdexcept>\nclass G {\npublic:\n    ~G() {\n        cout << "~G" << endl;\n    }\n};\nvoid f(vector<int> &v) {\n    G g;\n    v.at(10);\n}';
  const src = cppProg('    vector<int> v = {1, 2, 3};\n    try {\n        f(v);\n    } catch (const out_of_range &e) {\n        cout << e.what() << endl;\n    }', pre);
  assert.equal(cppOut(src), '~G\nvector::_M_range_check: __n (which is 10) >= this->size() (which is 3)\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  assert.ok(dbg.trace.some(e => e.nodeType === 'CatchBinding' && e.phase === 'exit'));
});

test('ADR-009 例 12：C++ 版では、どこも指さないポインタを nullptr と書く（C 版は NULL）', () => {
  const src = cppProg('    ListNode *head = new ListNode{1, nullptr};\n    ListNode *p = nullptr;\n    delete head;', 'struct ListNode {\n    int value;\n    ListNode *next;\n};');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const ev = dbg.trace.findLast(e => e.frameEnvs.at(-1)?.p === null && e.callStack.length);
  const cppVm = createCppProfile({ a: { label: 'a', code: '' } }).valueModel;
  assert.equal(cppVm.literal(ev.frameEnvs.at(-1).p), 'nullptr');
  const before = dbg.trace.find(e => e.frameEnvs.at(-1)?.head && !e.frameEnvs.at(-1).head.base?.__c?.freed);
  const node = before.frameEnvs.at(-1).head.base;
  assert.equal(cppVm.literal(node.fields.next), 'nullptr');
  assert.equal(vm.literal(null), 'NULL');
});

test('ADR-009 例 14：long の配列は、変わっていない時点で「変わった」と見せない（画面は値を JSON にして比べる）', () => {
  const dbg = new CDebugger(prog('    long a[3] = {1, 2, 3};\n    int x = 0;\n    x = 5;\n    a[1] = 7;'));
  const at = (line) => dbg.trace.findLast(e => e.loc?.line === line && e.frameEnvs.at(-1)?.a).frameEnvs.at(-1).a;
  const [before, same, after] = [at(6), at(7), at(8)].map(v => JSON.stringify(v));
  assert.equal(same, before);      // x = 5 の前後：a は同じ
  assert.notEqual(after, same);    // a[1] = 7 のあと：変わった
});

// ── ADR-010：関数へのポインタ・qsort・bsearch（Phase 6a） ─────────────────────────────

const fpPre = 'int add(int a, int b) {\n    return a + b;\n}\nint sub(int a, int b) {\n    return a - b;\n}';

test('ADR-010 例 1：関数へのポインタの変数は、指す関数の名前で見え、変数の列にも出る', () => {
  const dbg = new CDebugger(prog('    int (*f)(int, int) = add;\n    f = &sub;\n    int r = (*f)(7, 2);', fpPre));
  const after = dbg.trace.filter(e => e.callStack.length === 1 && e.frameEnvs.at(-1)?.f);
  assert.deepEqual([...new Set(after.map(e => vm.literal(e.frameEnvs.at(-1).f)))], ['add', 'sub']);
  assert.equal(vm.kind(after[0].frameEnvs.at(-1).f), 'string');   // 呼び出し先の値（JSFunction）でない：変数の列から外されない
  assert.equal(after[0].callStack[0].varTypes.f, 'int (*)(int, int)');
  assert.equal(stdout(prog('    int (*f)(int, int) = add;\n    f = &sub;\n    printf("%d\\n", (*f)(7, 2));', fpPre)), '5\n');
});

test('ADR-010 例 2：qsort は比べ方の関数を本物（glibc）と同じ順に呼び、その中では引数が配列の要素を指す', () => {
  const pre = 'int cmp(const void *a, const void *b) {\n    printf("%d,%d ", *(const int *)a, *(const int *)b);\n    return *(const int *)a - *(const int *)b;\n}';
  const src = prog('    int a[5] = {5, 3, 8, 1, 9};\n    qsort(a, 5, sizeof(int), cmp);', pre);
  assert.equal(stdout(src), '5,3 1,9 8,1 8,9 3,1 3,8 5,8 ');
  const dbg = new CDebugger(src);
  const inCmp = dbg.trace.find(e => e.callStack.at(-1)?.name === 'cmp');
  assert.equal(vm.literal(inCmp.frameEnvs.at(-1).a), '&a[0]');
  assert.equal(vm.literal(inCmp.frameEnvs.at(-1).b), '&a[1]');
});

test('ADR-010 例 3：void * が構造体の配列の要素を指すときは、要素と書く（&s[0]。&s[0].name[0] でなく）', () => {
  const pre = 'struct S {\n    char name[4];\n    int v;\n};\nint cmp(const void *a, const void *b) {\n    return ((const struct S *)a)->v - ((const struct S *)b)->v;\n}';
  const dbg = new CDebugger(prog('    struct S s[2] = {{"b", 2}, {"a", 1}};\n    qsort(s, 2, sizeof(struct S), cmp);', pre));
  const inCmp = dbg.trace.find(e => e.callStack.at(-1)?.name === 'cmp');
  assert.equal(vm.literal(inCmp.frameEnvs.at(-1).a), '&s[0]');
  assert.deepEqual(vm.pointer(inCmp.frameEnvs.at(-1).a).key, 0);
});

test('ADR-010 例 4：bsearch は (key, 要素) の順に比べ、見つからなければ NULL', () => {
  const pre = 'int cmp(const void *a, const void *b) {\n    printf("%d ", *(const int *)b);\n    return *(const int *)a - *(const int *)b;\n}';
  const src = prog('    int a[5] = {1, 3, 5, 7, 9};\n    int k = 7;\n    int *p = bsearch(&k, a, 5, sizeof(int), cmp);\n    k = 4;\n    printf("| %d %d\\n", (int)(p - a), bsearch(&k, a, 5, sizeof(int), cmp) == NULL);', pre);
  assert.equal(stdout(src), '5 9 7 5 3 | 3 1\n');   // 7 を探す：5 → 9 → 7。4 を探す：5 → 3 で見つからない
});

test('ADR-010 例 5：NULL の関数へのポインタを呼ぶと止める。比べ方の関数の型が違えば、書き方を添えて止める', () => {
  assert.equal(runError(prog('    int (*f)(int) = NULL;\n    f(1);')).cause.kind, 'null');
  const e = runError(prog('    int a[2] = {2, 1};\n    qsort(a, 2, sizeof(int), cmp);', 'int cmp(const int *a, const int *b) {\n    return *a - *b;\n}'));
  assert.match(e.message, /関数の型が合いません.*int 名前\(const void \*a, const void \*b\)/);
  assert.equal(e.gcc, "passing argument 4 of 'qsort' from incompatible pointer type");
});

test('ADR-010 例 6：名前のない引数のプロトタイプ（int f(int *);）を読む', () => {
  assert.equal(stdout('#include <stdio.h>\nint f(int *);\nint main(void) {\n    int x = 4;\n    printf("%d\\n", f(&x));\n    return 0;\n}\nint f(int *p) {\n    return *p;\n}\n'), '4\n');
});

test('ADR-010 例 7：C++ で多重定義した関数の名前は、入れる先の関数へのポインタの型で選ぶ', () => {
  const pre = 'int twice(int x) {\n    return x * 2;\n}\ndouble twice(double x) {\n    return x * 2;\n}';
  assert.equal(cppOut(cppProg('    int (*g)(int) = twice;\n    double (*h)(double) = twice;\n    cout << g(3) << " " << h(1.25) << endl;', pre)), '6 2.5\n');
  assert.equal(cppError(cppProg('    auto f = twice;', pre)).gcc, "unable to deduce 'auto' from 'twice'");
});

// ── ADR-010 の追記（6b）：sort の比べ方の関数・ラムダ式 ──────────────────────────────

const vecPre = '#include <vector>\n#include <string>\n#include <algorithm>';

test('ADR-010 例 8：sort は比べ方の関数を本物（libstdc++）と同じ順に呼び、その中では vector の並べ替えの途中が見える', () => {
  const pre = `${vecPre}\nbool cmp(int x, int y) {\n    cout << x << "," << y << " ";\n    return x < y;\n}`;
  const src = cppProg('    vector<int> v = {5, 3, 8, 1, 9};\n    sort(v.begin(), v.end(), cmp);', pre);
  assert.equal(cppOut(src), '3,5 8,3 8,5 1,3 9,1 9,8 ');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  // 1 を先頭へ動かす前に比べる所（1,3）：その時点の v は {3, 5, 8, 1, 9}
  const at = dbg.trace.find(e => e.callStack.at(-1)?.name === 'cmp' && e.frameEnvs.at(-1)?.x === 1);
  assert.deepEqual(at.frameEnvs[0].v.map(Number), [3, 5, 8, 1, 9]);
});

test('ADR-010 例 9：vector<string> の並べ替えの途中では、動かした元が空（""）に見える（libstdc++ の move と同じ）', () => {
  const pre = `${vecPre}\nbool shorter(const string &a, const string &b) {\n    return a.size() < b.size();\n}`;
  const dbg = new CDebugger(cppProg('    vector<string> w = {"a", "ccc", "bb"};\n    sort(w.begin(), w.end(), shorter);', pre), { lang: 'cpp' });
  const seen = dbg.trace.filter(e => e.callStack.at(-1)?.name === 'shorter').map(e => e.frameEnvs[0].w.map(s => vm.literal(s)).join(','));
  // 2 つ目の "ccc" を取り出して、先頭の "a" と比べている所（本物も gdb で {"a", "", "bb"} に見える）
  assert.ok(seen.includes('"a","","bb"'), seen.join(' | '));
});

test('ADR-010 例 10：ラムダ式の値は lambda#1。呼ぶと lambda#1 のフレームに、キャプチャした変数（作った時点のコピー）と引数が見える', () => {
  const src = cppProg('    int base = 10;\n    auto add = [base](int x) {\n        return x + base;\n    };\n    base = 100;\n    int r = add(5);\n    cout << r << endl;', vecPre);
  assert.equal(cppOut(src), '15\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const inLambda = dbg.trace.find(e => e.callStack.at(-1)?.name === 'lambda#1');
  assert.deepEqual([inLambda.frameEnvs.at(-1).base, inLambda.frameEnvs.at(-1).x], [10, 5]);
  assert.equal(vm.literal(inLambda.frameEnvs[0].add), 'lambda#1');
});

test('ADR-010 例 11：参照でキャプチャした変数（[&count]）は、外の変数を指す（メモリのビューは矢印）。書き換えると外が変わる', () => {
  const src = cppProg('    int count = 0;\n    auto bump = [&count](int k) {\n        count += k;\n    };\n    bump(3);\n    cout << count << endl;', vecPre);
  assert.equal(cppOut(src), '3\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const inLambda = dbg.trace.find(e => e.callStack.at(-1)?.name === 'lambda#1');
  assert.equal(vm.pointer(inLambda.frameEnvs.at(-1).count).variable, 'count');
  assert.equal(inLambda.callStack.at(-1).varTypes.count, 'int &');
});

test('ADR-010 例 12：キャプチャしていない外の変数を使うと、g++ と同じく止める', () => {
  const e = cppError(cppProg('    int k = 3;\n    auto f = [](int x) {\n        return x + k;\n    };\n    cout << f(1) << endl;', vecPre));
  assert.equal(e.gcc, "'k' is not captured");
  assert.match(e.message, /\[k\] か \[&k\] でキャプチャします/);
});

test('ADR-010 例 13：sort の比べ方の関数が <= だと、範囲の外へ進む所で止める', () => {
  const e = cppError(cppProg('    vector<int> v(40, 7);\n    sort(v.begin(), v.end(), [](int a, int b) {\n        return a <= b;\n    });', vecPre));
  assert.equal(e.cause.kind, 'out-of-bounds');
});

// ── ADR-011：継承・仮想関数（Phase 7） ──────────────────────────────────────────

const animalPre = 'class Animal {\nprotected:\n    int legs;\npublic:\n    Animal(int l) : legs(l) {\n        cout << "Animal" << endl;\n    }\n    ~Animal() {\n        cout << "~Animal" << endl;\n    }\n    int getLegs() const {\n        return legs;\n    }\n};\nclass Dog : public Animal {\n    int tricks;\npublic:\n    Dog() : Animal(4), tricks(1) {\n        cout << "Dog" << endl;\n    }\n    ~Dog() {\n        cout << "~Dog" << endl;\n    }\n    void learn() {\n        tricks++;\n        legs = 4;\n    }\n};';

test('ADR-011 例 1：派生クラスのオブジェクトは、基底クラスのフィールドの後ろに自分のフィールドが並ぶ。作るのは基底が先、壊すのは逆', () => {
  const src = cppProg('    {\n        Dog d;\n        d.learn();\n        cout << d.getLegs() << endl;\n    }', animalPre);
  assert.equal(cppOut(src), 'Animal\nDog\n4\n~Dog\n~Animal\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const ev = dbg.trace.find(e => e.callStack.at(-1)?.name === 'Dog::learn');
  assert.deepEqual(ev.frameEnvs[0].d.__c.ctype.fields.map(f => f.name), ['legs', 'tricks']);
  assert.equal(ev.callStack.at(-1).varTypes.this, 'Dog *');
  const inGet = dbg.trace.find(e => e.callStack.at(-1)?.name === 'Animal::getLegs');
  assert.equal(inGet.callStack.at(-1).varTypes.this, 'Animal *');   // 基底クラスのメンバー関数の this は基底クラスへのポインタ
});

test('ADR-011 例 2：基底クラスへのポインタ・参照は、派生クラスのオブジェクトの全体を指す（矢印は d の箱へ）。値で写すと基底クラスの部分だけ', () => {
  const pre = 'struct Point {\n    int x;\n    int y;\n};\nstruct Point3 : Point {\n    int z;\n};';
  const src = cppProg('    Point3 q;\n    q.x = 1;\n    q.y = 2;\n    q.z = 3;\n    Point *p = &q;\n    Point r = q;\n    cout << p->x << r.y << sizeof(Point3) << endl;', pre);
  assert.equal(cppOut(src), '1212\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const last = dbg.trace.findLast(e => e.frameEnvs.at(-1)?.r);
  const v = last.frameEnvs.at(-1);
  assert.equal(vm.literal(v.p), '&q');
  assert.deepEqual(Object.keys(v.r.fields), ['x', 'y']);
});

test('ADR-011 例 3：基底クラスの private は派生クラスから使えない。protected は使えるがクラスの外からは使えない（g++ と同じ文面）', () => {
  const pre = 'class A {\n    int secret;\nprotected:\n    int prot;\npublic:\n    A() : secret(1), prot(2) {}\n};\nclass B : public A {\npublic:\n    int get() {\n        return secret;\n    }\n};';
  assert.equal(cppError(cppProg('    B b;\n    cout << b.get() << endl;', pre)).gcc, "'int A::secret' is private within this context");
  const pre2 = pre.replace('return secret;', 'return prot;');
  assert.equal(cppError(cppProg('    B b;\n    cout << b.prot << endl;', pre2)).gcc, "'int A::prot' is protected within this context");
});

const shapePre = 'class Shape {\npublic:\n    Shape() {\n        cout << "make " << kind() << endl;\n    }\n    virtual ~Shape() {\n        cout << "~Shape" << endl;\n    }\n    virtual string kind() const {\n        return "shape";\n    }\n    virtual double area() const = 0;\n};\nclass Sq : public Shape {\n    double s;\npublic:\n    Sq(double x) : s(x) {}\n    ~Sq() {\n        cout << "~Sq" << endl;\n    }\n    string kind() const override {\n        return "square";\n    }\n    double area() const override {\n        return s * s;\n    }\n};';

test('ADR-011 例 4：仮想関数は、ポインタ・参照を通しても実際の型の関数を呼ぶ（フレームは Sq::area）。作っている途中は基底クラスの関数', () => {
  const src = cppProg('    Shape *p = new Sq(3);\n    cout << p->kind() << " " << p->area() << endl;\n    delete p;', `#include <string>\n${shapePre}`);
  assert.equal(cppOut(src), 'make shape\nsquare 9\n~Sq\n~Shape\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  assert.ok(dbg.trace.some(e => e.callStack.at(-1)?.name === 'Sq::area'));
});

test('ADR-011 例 5：大きさは g++ と同じ（仮想関数のあるクラスは先頭の隠れたポインタの 8 バイト、単純でない基底クラスの詰め物の所に派生クラスのフィールド）', () => {
  assert.equal(cppOut(cppProg('    cout << sizeof(Shape) << " " << sizeof(Sq) << endl;', `#include <string>\n${shapePre}`)), '8 16\n');
  // 単純でない基底クラス（コンストラクタがある）の後ろの詰め物の所に、派生クラスのフィールドを置く（A は 8、E も 8。C の構造体の B を基底にした D は 12）
  const pre = 'class A {\n    int v;\npublic:\n    char e;\n    A() : v(1), e(2) {}\n};\nclass E : public A {\n    char f;\n};\nstruct B {\n    int x;\n    char c;\n};\nstruct D : B {\n    char d;\n};';
  assert.equal(cppOut(cppProg('    cout << sizeof(A) << " " << sizeof(E) << " " << sizeof(B) << " " << sizeof(D) << endl;', pre)), '8 8 8 12\n');
});

test('ADR-011 例 6：純粋仮想関数のある抽象クラスは変数にできない。override に合う仮想関数がなければ止める（g++ と同じ文面）', () => {
  assert.equal(cppError(cppProg('    Shape s;', `#include <string>\n${shapePre}`)).gcc, "cannot declare variable 's' to be of abstract type 'Shape'");
  const pre = `#include <string>\n${shapePre}\nclass Bad : public Sq {\npublic:\n    Bad() : Sq(1) {}\n    int sides() override {\n        return 4;\n    }\n};`;
  assert.equal(cppError(cppProg('    Bad b;', pre)).gcc, "'int Bad::sides()' marked 'override', but does not override");
});

test('ADR-011 例 7：デストラクタが virtual でない基底クラスへのポインタで、派生クラスのオブジェクトを delete すると止める', () => {
  const pre = 'class B {\npublic:\n    virtual void f() {}\n    ~B() {}\n};\nclass D : public B {\npublic:\n    ~D() {}\n};';
  const e = cppError(cppProg('    B *p = new D();\n    delete p;', pre));
  assert.match(e.message, /B のデストラクタが virtual でないので、D の部分が壊されません/);
});

// ── ADR-012：演算子の多重定義（Phase 7c） ──────────────────────────────────────

const vecOpPre = 'struct Vec {\n    int x;\n    int y;\n    Vec operator+(const Vec &o) const {\n        Vec r = {x + o.x, y + o.y};\n        return r;\n    }\n};\nostream &operator<<(ostream &os, const Vec &v) {\n    os << "(" << v.x << ", " << v.y << ")";\n    return os;\n}';

test('ADR-012 例 1：a + b はメンバー関数 Vec::operator+ の呼び出し（フレームの this は a、引数 o は b）', () => {
  const src = cppProg('    Vec a = {1, 2};\n    Vec b = {3, 4};\n    Vec c = a + b;\n    cout << c.x << c.y << endl;', vecOpPre);
  assert.equal(cppOut(src), '46\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const ev = dbg.trace.find(e => e.callStack.at(-1)?.name === 'Vec::operator+');
  assert.equal(vm.literal(ev.frameEnvs.at(-1).this), '&a');
  assert.equal(vm.literal(ev.frameEnvs.at(-1).o), '&b');   // 参照の引数：b の箱への矢印
});

test('ADR-012 例 2：cout << v は operator<<(cout, v) の呼び出し。返した os に << が続く', () => {
  const src = cppProg('    Vec v = {1, 2};\n    cout << "v = " << v << "!" << endl;', vecOpPre);
  assert.equal(cppOut(src), 'v = (1, 2)!\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const ev = dbg.trace.find(e => e.callStack.at(-1)?.name === 'operator<<');
  assert.equal(vm.literal(ev.frameEnvs.at(-1).os), 'cout');
});

test('ADR-012 例 3：比べ方の関数を渡さない sort は、クラスの operator< を libstdc++ と同じ順に呼ぶ', () => {
  const pre = '#include <vector>\n#include <algorithm>\nstruct P {\n    int v;\n    bool operator<(const P &o) const {\n        cout << v << "," << o.v << " ";\n        return v < o.v;\n    }\n};';
  assert.equal(cppOut(cppProg('    vector<P> ps = {{5}, {3}, {8}, {1}, {9}};\n    sort(ps.begin(), ps.end());', pre)), '3,5 8,3 8,5 1,3 9,1 9,8 ');
});

test('ADR-012 例 4：演算子の関数がなければ、g++ と同じ文面で止める', () => {
  const e = cppError(cppProg('    Vec a = {1, 2};\n    Vec c = a - a;', vecOpPre));
  assert.equal(e.gcc, "no match for 'operator-' (operand types are 'Vec' and 'Vec')");
  const e2 = cppError(cppProg('    Vec a = {1, 2};\n    cout << a << endl;', 'struct Vec {\n    int x;\n    int y;\n};'));
  assert.match(e2.message, /Vec を cout に書く関数がありません（ostream &operator<<\(ostream &os, const Vec &v\) を書きます）/);
});

test('ADR-012 例 5：式評価で cout << endl の endl は endl と書く（これまで [object Object] と書いていた）', () => {
  const dbg = new CDebugger(cppProg('    cout << 1 << endl;', ''), { lang: 'cpp' });
  const ev = dbg.trace.find(e => e.value?.__type__ === 'CManip');
  assert.equal(vm.literal(ev.value), 'endl');
});

test('ADR-013 例 4：式評価で、代入の左辺の参照を返す呼び出し（first(v) += 5・p[0] = 7）にも、呼び出しの結果の値の行が出る', () => {
  const pre = '#include <vector>\nint &first(vector<int> &v) {\n    return v[0];\n}\nclass Vec {\n    int x;\npublic:\n    Vec(int a) : x(a) {}\n    int &operator[](int i) {\n        return x;\n    }\n};';
  const src = cppProg('    vector<int> v = {1, 2};\n    first(v) = 10;\n    first(v) += 5;\n    int &r = first(v);\n    Vec p(3);\n    p[0] = 7;', pre);
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const main = dbg.trace.filter(e => e.callStack.length === 1 && e.phase === 'exit');
  const callRow = (code, type = 'CallExpression') => {
    const line = src.split('\n').findIndex(l => l.trim() === code) + 1;
    return main.find(e => e.loc.line === line && e.nodeType === type);
  };
  assert.equal(vm.literal(callRow('first(v) = 10;').value), '1');
  assert.equal(vm.literal(callRow('first(v) += 5;').value), '10');
  assert.equal(vm.literal(callRow('int &r = first(v);').value), '15');
  assert.equal(vm.literal(callRow('p[0] = 7;', 'MemberExpression').value), '3');   // 値として読む p[0] と同じ形の行
});

// ── ADR-014：関数オブジェクト（operator()。Phase 9） ──────────────────────────────

const addPre = 'class Add {\n    int base;\npublic:\n    Add(int b) : base(b) {}\n    int operator()(int x) const {\n        return base + x;\n    }\n};\nclass Counter {\n    int count;\npublic:\n    Counter() : count(0) {}\n    int operator()() {\n        count++;\n        return count;\n    }\n};';

test('ADR-014 例 1：関数オブジェクトを呼ぶと operator() のフレームになり、式評価に呼び出しの結果の行が出る。フィールドを書き換える operator() も呼べる', () => {
  const src = cppProg('    Add add5(5);\n    int r = add5(3);\n    Counter c;\n    c();\n    c();\n    cout << r << " " << c() << " " << Add(10)(1) << endl;', addPre);
  assert.equal(cppOut(src), '8 3 11\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const inAdd = dbg.trace.find(e => e.callStack.at(-1)?.name === 'Add::operator()');
  assert.ok(inAdd, 'Add::operator() のフレームがない');
  const line = src.split('\n').findIndex(l => l.trim() === 'int r = add5(3);') + 1;
  const row = dbg.trace.find(e => e.loc?.line === line && e.phase === 'exit' && e.nodeType === 'CallExpression' && e.callStack.length === 1);
  assert.equal(vm.literal(row.value), '8');
});

test('ADR-014 例 2：sort の比べ方に関数オブジェクトを渡すと、operator() を libstdc++ と同じ順に呼ぶ', () => {
  const pre = '#include <vector>\n#include <algorithm>\nstruct Desc {\n    bool operator()(int a, int b) const {\n        return a > b;\n    }\n};';
  const src = cppProg('    vector<int> v = {5, 1, 4, 2, 3};\n    sort(v.begin(), v.end(), Desc());\n    for (int x : v) {\n        cout << x;\n    }', pre);
  assert.equal(cppOut(src), '54321');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  // Desc::operator() の本体に入るたびに、引数 a・b を記録する（続けての呼び出しの間に main のイベントは挟まらない）
  const calls = dbg.trace.filter(e => e.callStack.at(-1)?.name === 'Desc::operator()' && e.nodeType === 'BlockStatement' && e.phase === 'enter')
    .map(e => `${vm.literal(e.frameEnvs.at(-1).a)},${vm.literal(e.frameEnvs.at(-1).b)}`);
  assert.deepEqual(calls.slice(0, 3), ['1,5', '1,5', '4,5']);
});

test('ADR-014 例 3：operator() がなければ g++ と同じ文面で止める。フィールドを書き換えうる関数オブジェクトは sort に渡せない（まだ対応していない）', () => {
  const e = cppError(cppProg('    Point p = {1};\n    int y = p(2);', 'struct Point {\n    int x;\n};'));
  assert.equal(e.gcc, "no match for call to '(Point) (int)'");
  const pre = '#include <vector>\n#include <algorithm>\nstruct Count {\n    int n = 0;\n    bool operator()(int a, int b) {\n        n++;\n        return a < b;\n    }\n};';
  const e2 = cppError(cppProg('    vector<int> v = {2, 1};\n    Count count;\n    sort(v.begin(), v.end(), count);', pre));
  assert.match(e2.message, /operator\(\) に const を付けます/);
});

test('ADR-011 例 12（台帳 XR-008）：派生クラスの値のフィールドを、宣言したクラスごとにまとめる（基底クラスのものが先。基底クラスのないクラスはまとめない）', () => {
  const pre = 'class Animal {\npublic:\n    int legs;\n    Animal(int l) : legs(l) {}\n};\nclass Cat : public Animal {\npublic:\n    int lives;\n    Cat() : Animal(4), lives(9) {}\n};\nclass Kitten : public Cat {\npublic:\n    int age;\n    Kitten() : age(1) {}\n};';
  const dbg = new CDebugger(cppProg('    Animal a(2);\n    Cat c;\n    Kitten k;', pre), { lang: 'cpp' });
  const env = dbg.trace.findLast(e => e.frameEnvs.at(-1)?.k)?.frameEnvs.at(-1);
  const cp = createCppProfile({ a: { label: 'a', code: '' } });
  const groups = (v) => cp.valueModel.fieldGroups(v);
  assert.equal(groups(env.a), null);
  assert.deepEqual(groups(env.c), [{ label: 'Animal', keys: ['legs'] }, { label: 'Cat', keys: ['lives'] }]);
  assert.deepEqual(groups(env.k), [{ label: 'Animal', keys: ['legs'] }, { label: 'Cat', keys: ['lives'] }, { label: 'Kitten', keys: ['age'] }]);
});

// ── ADR-015：型変換の演算子と C++ のキャスト（Phase 10） ──────────────────────────

const meterPre = 'class Meter {\n    int v;\npublic:\n    Meter(int x) : v(x) {}\n    operator int() const {\n        return v;\n    }\n};\nclass Flag {\n    bool on;\npublic:\n    Flag(bool b) : on(b) {}\n    explicit operator bool() const {\n        return on;\n    }\n};\nint twice(int x) {\n    return 2 * x;\n}';

test('ADR-015 例 1：クラスの値を数として使うと、型変換の演算子のフレームになり、式評価には元の式の場所に変換した値の行が出る', () => {
  const src = cppProg('    Meter m(5);\n    int b = m + 1;\n    int c = twice(m);\n    cout << m << " " << b << " " << c << endl;', meterPre);
  assert.equal(cppOut(src), '5 6 10\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  assert.ok(dbg.trace.some(e => e.callStack.at(-1)?.name === 'Meter::operator int'), 'Meter::operator int のフレームがない');
  const line = src.split('\n').findIndex(l => l.trim() === 'int b = m + 1;') + 1;
  const rows = dbg.trace.filter(e => e.loc?.line === line && e.phase === 'exit' && e.callStack.length === 1).map(e => `${e.nodeType}=${vm.literal(e.value)}`);
  assert.deepEqual(rows.slice(0, 3), ['CallExpression=5', 'Literal=1', 'BinaryExpression=6']);
});

test('ADR-015 例 2：explicit operator bool は、条件の中と static_cast でだけ使える（暗黙の変換は、書き方を添えて止める）', () => {
  assert.equal(cppOut(cppProg('    Flag f(true);\n    if (f) {\n        cout << "on" << endl;\n    }\n    bool g = static_cast<bool>(f);\n    cout << g << !f << endl;', meterPre)), 'on\n10\n');
  const e = cppError(cppProg('    Flag f(true);\n    bool b = f;', meterPre));
  assert.equal(e.gcc, "cannot convert 'Flag' to 'bool' in initialization");
  assert.match(e.message, /operator bool は explicit なので、static_cast<bool>\(…\) と書いて変換します/);
});

test('ADR-015 例 3：int(x)・static_cast<int>(x) は (int)x と同じ。型変換の演算子が 2 つで決まらなければ g++ と同じ文面で止める', () => {
  assert.equal(cppOut(cppProg('    double d = 2.7;\n    cout << int(d) << static_cast<int>(d) << (int)d << endl;', '')), '222\n');
  const pre = 'class Two {\npublic:\n    operator int() const {\n        return 1;\n    }\n    operator double() const {\n        return 2;\n    }\n};';
  assert.equal(cppError(cppProg('    Two t;\n    long x = t;', pre)).gcc, "conversion from 'Two' to 'long int' is ambiguous");
  assert.equal(cppOut(cppProg('    Two t;\n    double y = t;\n    int z = t;\n    cout << y << z << endl;', pre)), '21\n');   // 同じ型があれば、それを使う
});

// ── ADR-011 の追記：紛らわしい構文エラーを直す（メンバーの初期値・空の { }・初期化つきのキャプチャ） ──

test('ADR-011 例 8：メンバーの初期値（int count = 10;）は、コンストラクタの初期化子の並びになければ使われる', () => {
  const pre = 'class Counter {\n    int count = 10;\n    int step{2};\npublic:\n    Counter() {}\n    Counter(int c) : count(c) {}\n    int get() const {\n        return count + step;\n    }\n};';
  assert.equal(cppOut(cppProg('    Counter a;\n    Counter b(100);\n    cout << a.get() << " " << b.get() << endl;', pre)), '12 102\n');
});

test('ADR-011 例 9：P r{};・int k{};（空の { }）は 0 や初期値で初期化する変数。{ } に書かなかったフィールドはメンバーの初期値', () => {
  const pre = 'struct Point {\n    int x = 1;\n    int y = 2;\n};';
  assert.equal(cppOut(cppProg('    Point q = {7};\n    Point r{};\n    int k{};\n    cout << q.x << q.y << r.x << r.y << k << endl;', pre)), '72120\n');
});

test('ADR-011 例 10：初期化つきのキャプチャ（[m = k + 1]）は、作った時点の式の値を持つ', () => {
  assert.equal(cppOut(cppProg('    int k = 1;\n    auto f = [m = k + 1](int x) {\n        return m * x;\n    };\n    k = 10;\n    cout << f(3) << endl;', '')), '6\n');
});

test('ADR-011 例 11：C の構造体のフィールドに初期値を書くと、書けないことを説明して止める（gcc と同じ行・文面）', () => {
  const e = runError('#include <stdio.h>\nstruct S {\n    int v = 1;\n};\nint main(void) {\n    return 0;\n}\n');
  assert.match(e.message, /C の構造体のフィールドには初期値を書けません/);
  assert.equal(e.gcc, "expected ':', ',', ';', '}' or '__attribute__' before '=' token");
});

// ── ADR-013：参照を返す関数（Phase 8） ────────────────────────────────────────

test('ADR-013 例 1：参照を返す関数の呼び出しは、返した変数そのもの（first(v) = 10 で v[0] が変わる。int &r = larger(a, b) は a か b を指す）', () => {
  const pre = '#include <vector>\nint &first(vector<int> &v) {\n    return v[0];\n}\nint &larger(int &a, int &b) {\n    if (a > b) {\n        return a;\n    }\n    return b;\n}';
  const src = cppProg('    vector<int> v = {1, 2};\n    first(v) = 10;\n    int a = 3;\n    int b = 7;\n    int &r = larger(a, b);\n    r = 100;\n    cout << v[0] << " " << b << endl;', pre);
  assert.equal(cppOut(src), '10 100\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const last = dbg.trace.findLast(e => e.frameEnvs.at(-1)?.r);
  assert.equal(vm.pointer(last.frameEnvs.at(-1).r).variable, 'b');
});

test('ADR-013 例 2：Vec &operator+=（return *this）・int &operator[]・operator=・++ を書ける', () => {
  const pre = 'class Vec {\n    int x;\npublic:\n    Vec(int a) : x(a) {}\n    Vec &operator+=(const Vec &o) {\n        x += o.x;\n        return *this;\n    }\n    int &operator[](int i) {\n        return x;\n    }\n    Vec &operator++() {\n        x++;\n        return *this;\n    }\n};';
  assert.equal(cppOut(cppProg('    Vec p(1);\n    Vec q(10);\n    (p += q) += q;\n    p[0] = p[0] * 2;\n    ++++p;\n    cout << p[0] << endl;', pre)), '44\n');
});

test('ADR-013 例 3：関数の中の変数・一時的な値への参照を返すと止める（g++ は警告。使うと結果が決まらない）', () => {
  assert.equal(cppError(cppProg('    int y = bad();', 'int &bad() {\n    int x = 1;\n    return x;\n}')).gcc, "reference to local variable 'x' returned");
  assert.equal(cppError(cppProg('    int y = tmp(1);', 'const int &tmp(int a) {\n    return a + 1;\n}')).gcc, 'returning reference to temporary');
});

const sumProg = (n) => prog(`    printf("%d\\n", sum(${n}));`, 'int sum(int n) {\n    if (n == 0) return 0;\n    return n + sum(n - 1);\n}');

test('ADR-016 例 1：深さ 500 の再帰も最後まで動く（前は 150 段ほどで止まった）', () => {
  assert.equal(stdout(sumProg(500)), '125250\n');
});

test('ADR-016 例 2：このツールで扱える深さ（3000 段。台帳 XR-030 の前は 1000 段）を超えると、止まらない再帰と決めつけずに説明する（ADR-004 の追記「再帰の深さ」）', () => {
  const e = runError(sumProg(3000));
  assert.equal(e.cause?.kind ?? e.kind, 'stack-overflow');
  assert.match(e.message, /関数の呼び出しが、このツールで扱える深さ（3000 段）を超えました/);
  assert.match(e.message, /止まる再帰なら、本物の処理系ではもっと深くまで動きます/);
  assert.doesNotMatch(e.message, /再帰が止まっていない可能性があります/);
});

test('ADR-016 例 3：止まらない再帰も、同じ説明で止まる', () => {
  const e = runError(prog('    f(1);', 'int f(int n) { return f(n + 1); }'));
  assert.match(e.message, /関数の呼び出しが、このツールで扱える深さ（3000 段）を超えました。再帰が止まっていないか確かめてください/);
});

test('ADR-016 の追記 例 4（台帳 XR-030）：深さ 3,000 段（main を含めて）の再帰も最後まで動く（前は 1,000 段を超えると止まった）', () => {
  assert.equal(stdout(sumProg(2998)), '4495501\n');
});

test('ADR-017 例 1：深い再帰（sum(998)）の記録で、変数を写す回数がイベントの数に比例する（深さの 2 乗にならない。表示は変わらず、速くなる）', async () => {
  const { Scope } = await import('js-interpreter/core');
  const orig = Scope.prototype.snapshotFrom;
  let k = 0;
  Scope.prototype.snapshotFrom = function (...a) { k++; return orig.apply(this, a); };
  let events;
  try { events = runC(sumProg(998)).trace.length; } finally { Scope.prototype.snapshotFrom = orig; }
  assert.ok(k < events * 5, `写した回数 ${k}・イベント ${events}`);
});

// ── ADR-018：テンプレート（台帳 XR-025。見せ方は GoVisualizer の ADR-007 の案 A） ──
const tplPre = 'template <typename T>\nT maxOf(T a, T b) {\n    if (a > b) {\n        return a;\n    }\n    return b;\n}\ntemplate <typename T>\nclass Stack {\npublic:\n    void push(T v) {\n        items[n] = v;\n        n++;\n    }\n    T pop() {\n        n--;\n        return items[n];\n    }\nprivate:\n    T items[10];\n    int n = 0;\n};';
/** 名前が name のフレームの、最初のイベントの { 名前, 変数の型（画面の言語プロファイルが引くもの） } */
function frameView(src, name) {
  const cpp = createCppProfile({ a: { label: 'a', code: '' } });
  const ev = new CDebugger(src, { lang: 'cpp' }).trace.find(e => e.callStack.at(-1)?.name === name && Object.keys(e.callStack.at(-1).varTypes).length);
  assert.ok(ev, `フレーム ${name} がない`);
  const f = ev.callStack.at(-1);
  return { name: f.name, types: Object.fromEntries(Object.keys(f.varTypes).map(k => [k, cpp.varType(k, f, ev.callStack)])) };
}

test('ADR-018 例 1：maxOf(3, 5) と呼ぶと、コールスタックは maxOf<int>（推論した型引数）、変数は int a・int b', () => {
  const src = cppProg('    int x = maxOf(3, 5);\n    cout << x << endl;', tplPre);
  assert.deepEqual(frameView(src, 'maxOf<int>'), { name: 'maxOf<int>', types: { a: 'int', b: 'int' } });
  assert.equal(cppOut(src), '5\n');
});

test('ADR-018 例 2：maxOf<double>(2, 7.5) と型を書くと、2 は double に変換して maxOf<double> を呼ぶ', () => {
  const src = cppProg('    double z = maxOf<double>(2, 7.5);\n    cout << z << endl;', tplPre);
  assert.deepEqual(frameView(src, 'maxOf<double>').types, { a: 'double', b: 'double' });
  assert.equal(cppOut(src), '7.5\n');
});

test('ADR-018 例 3：Stack<int> st; の変数の型は Stack<int>、メンバー関数のフレームは Stack<int>::push', () => {
  const src = cppProg('    Stack<int> st;\n    st.push(10);\n    cout << st.pop() << endl;', tplPre);
  assert.deepEqual(frameView(src, 'Stack<int>::push'), { name: 'Stack<int>::push', types: { this: 'Stack<int> *', v: 'int' } });
  const cpp = createCppProfile({ a: { label: 'a', code: '' } });
  const ev = new CDebugger(src, { lang: 'cpp' }).trace.filter(e => e.callStack.length === 1).at(-1);
  assert.equal(cpp.varType('st', ev.callStack[0], ev.callStack), 'Stack<int>');
  assert.equal(cppOut(src), '10\n');
});

test('ADR-018 例 4：maxOf(3, 2.5) は T が 1 つに決まらないコンパイルエラー（英語は g++ と同じ文面）', () => {
  const e = cppError(cppProg('    cout << maxOf(3, 2.5) << endl;', tplPre));
  assert.match(e.message, /関数テンプレート maxOf の T が 1 つに決まりません（int と double）/);
  assert.equal(e.gcc, "no matching function for call to 'maxOf(int, double)'");
});

// ── ADR-018 の追記：テンプレートの作業で見つけた作り方（string(…)・構造体の P{…}） ──
test('ADR-018 例 5：string("ab")・string()・string(3, \'x\') で、一時的な string を作れる（g++ と同じ出力）', () => {
  const src = cppProg('    string s = string("ab");\n    string e = string();\n    string a(3, \'x\');\n    cout << s << "|" << e << "|" << a << "|" << string(2, \'*\') << endl;', '#include <string>');
  assert.equal(cppOut(src), 'ab||xxx|**\n');
});

test('ADR-018 例 6：コンストラクタのない構造体を Point p = Point{2, 1.5}; と作れる（フィールドを順に）', () => {
  const src = cppProg('    Point p = Point{2, 1.5};\n    cout << p.x << " " << p.y << endl;', 'struct Point {\n    int x;\n    double y;\n};');
  assert.equal(cppOut(src), '2 1.5\n');
});

test('ADR-018 例 7：string("abc", 2)（文字列と文字の数）は「まだ対応していません」', () => {
  const e = cppError(cppProg('    string s("abc", 2);\n    cout << s << endl;', '#include <string>'));
  assert.match(e.message, /string の作り方のうち、.* はまだ対応していません/);
});

// ── ADR-019：return で中身を移す（ムーブ）。g++ と同じく、値で受け取った引数・別々のローカル変数を返すと、元は空になる ──
/** 名前が name のフレームの、最後の時点の変数 v の書き方 */
function lastVarIn(src, name, v) {
  const ev = new CDebugger(src, { lang: 'cpp' }).trace.filter(e => e.callStack.at(-1)?.name === name).at(-1);
  assert.ok(ev, `フレーム ${name} がない`);
  return vm.literal(ev.frameEnvs.at(-1)[v]);
}
const movePre = '#include <string>\nstring pick(string a, string b) {\n    return b;\n}\nstring make() {\n    string t = "made";\n    return t;\n}\nstring keep(const string s) {\n    return s;\n}';

test('ADR-019 例 1：値で受け取った引数 b を return b; で返すと、中身が返り値へ移り、b は "" になる（g++ と同じ）', () => {
  const src = cppProg('    string z = pick("x", "y");\n    cout << z << endl;', movePre);
  assert.equal(lastVarIn(src, 'pick', 'b'), '""');
  assert.equal(cppOut(src), 'y\n');
});

test('ADR-019 例 2：すべての return が同じローカル変数 t を返すときは、移さずにそのまま返す（t は "made" のまま）', () => {
  assert.equal(lastVarIn(cppProg('    string w = make();\n    cout << w << endl;', movePre), 'make', 't'), '"made"');
});

test('ADR-019 例 3：const の引数は移せないので、写して返す（s は変わらない）', () => {
  assert.equal(lastVarIn(cppProg('    string k = keep("k");\n    cout << k << endl;', movePre), 'keep', 's'), '"k"');
});

test('ADR-019 例 4：2 つのローカル変数のどちらかを返す関数では、返した変数もデストラクタが呼ばれる（g++ と同じ出力）', () => {
  const pre = 'class Tag {\npublic:\n    Tag(int k) : id(k) {\n    }\n    ~Tag() {\n        cout << "bye " << id << endl;\n    }\n    int id;\n};\nTag twoLocals(int c) {\n    Tag x(1);\n    Tag y(2);\n    if (c > 0) {\n        return x;\n    }\n    return y;\n}';
  assert.equal(cppOut(cppProg('    Tag t = twoLocals(0);\n    cout << t.id << endl;', pre)), 'bye 2\nbye 1\n2\nbye 2\n');
});

// ── ADR-020：書いた写すコンストラクタを、本物と同じ所で呼ぶ ──
const copyPre = 'class C {\npublic:\n    C() {\n    }\n    C(const C &o) : n(o.n + 1) {\n        cout << "copy " << n << endl;\n    }\n    int n = 0;\n};\nstruct Holder {\n    C c;\n    int k = 0;\n};\nvoid take(C c) {\n    cout << "take " << c.n << endl;\n}\nC give(C c) {\n    return c;\n}';

test('ADR-020 例 1：C b = a; と C b(a); は、書いた写すコンストラクタを呼ぶ（g++ と同じ出力）', () => {
  assert.equal(cppOut(cppProg('    C a;\n    C b = a;\n    C e(a);\n    cout << b.n << e.n << endl;', copyPre)), 'copy 1\ncopy 1\n11\n');
});

test('ADR-020 例 2：値で渡す引数・値で返す return も、写すコンストラクタを呼ぶ（give(a) は 2 回）', () => {
  assert.equal(cppOut(cppProg('    C a;\n    take(a);\n    C g = give(a);\n    cout << g.n << endl;', copyPre)), 'copy 1\ntake 1\ncopy 1\ncopy 2\n2\n');
});

test('ADR-020 例 3：写すコンストラクタを書いていない構造体を写すと、フィールドのクラスの写すコンストラクタを呼ぶ', () => {
  assert.equal(cppOut(cppProg('    Holder h1;\n    Holder h2 = h1;\n    cout << h2.c.n << endl;', copyPre)), 'copy 1\n1\n');
});

test('ADR-020 例 4：写すコンストラクタのあるクラスの vector は「まだ対応していません」（黙って写さない）', () => {
  const e = cppError(cppProg('    vector<C> v;\n    cout << v.size() << endl;', `#include <vector>\n${copyPre}`));
  assert.match(e.message, /写すコンストラクタのあるクラス（C）を vector・map の要素にすること はまだ対応していません/);
});

// ── ADR-021：クラスの配列の要素ごとに、コンストラクタ・デストラクタを呼ぶ ──
const arrPre = 'class C {\npublic:\n    C() : id(0) {\n        cout << "make " << id << endl;\n    }\n    C(int v) : id(v) {\n        cout << "make " << id << endl;\n    }\n    ~C() {\n        cout << "bye " << id << endl;\n    }\n    int id;\n};';

test('ADR-021 例 1：C a[2]; は要素ごとに引数のないコンストラクタを呼び、スコープの終わりに後ろの要素からデストラクタを呼ぶ', () => {
  assert.equal(cppOut(cppProg('    {\n        C a[2];\n        cout << "mid" << endl;\n    }', arrPre)), 'make 0\nmake 0\nmid\nbye 0\nbye 0\n');
});

test('ADR-021 例 2：C b[3] = {C(1), 2}; は書いた要素をその値で作り、残りを引数のないコンストラクタで作る', () => {
  assert.equal(cppOut(cppProg('    {\n        C b[3] = {C(1), 2};\n    }', arrPre)), 'make 1\nmake 2\nmake 0\nbye 0\nbye 2\nbye 1\n');
});

test('ADR-021 例 3：フィールドの配列 C items[2] も、オブジェクトを作るときに要素ごとに作る', () => {
  assert.equal(cppOut(cppProg('    {\n        Box bx;\n    }', `${arrPre}\nstruct Box {\n    C items[2];\n};`)), 'make 0\nmake 0\nbye 0\nbye 0\n');
});

test('ADR-021 例 4：引数のないコンストラクタがないクラスの配列 C a[2]; はコンパイルエラー（g++ と同じ文面）', () => {
  const e = cppError(cppProg('    D a[2];\n    cout << a[0].id << endl;', 'class D {\npublic:\n    D(int v) : id(v) {\n    }\n    int id;\n};'));
  assert.match(e.message, /D には引数のないコンストラクタがないので、配列 a の要素を作れません/);
  assert.equal(e.gcc, "no matching function for call to 'D::D()'");
});

// ── ADR-022：メンバーの初期値と { } の初期化の書き方を、本物どおりに受け付ける ──
const tagPre = 'class Tag {\npublic:\n    Tag(string s) : text(s) {\n        cout << "tag " << text << endl;\n    }\n    string text;\n};';

test('ADR-022 例 1：配列のフィールドの初期値 int nums[3] = {1, 2, 3}; を使える（書かなかった要素は 0）', () => {
  assert.equal(cppOut(cppProg('    Grid g;\n    cout << g.nums[2] << g.zeros[3] << endl;', 'class Grid {\npublic:\n    int nums[3] = {1, 2, 3};\n    int zeros[4] = {9};\n};')), '30\n');
});

test('ADR-022 例 2：フィールドの初期値 Tag tag = Tag("t"); は、コンストラクタを 1 回だけ呼ぶ', () => {
  assert.equal(cppOut(cppProg('    Note n;\n    cout << n.tag.text << endl;', `#include <string>\n${tagPre}\nclass Note {\npublic:\n    Tag tag = Tag("t");\n};`)), 'tag t\nt\n');
});

test('ADR-022 例 3：int a[3]{4, 5, 6};・S u{{5, 6}, 7}; のように = のない { } で配列・構造体を初期化できる', () => {
  assert.equal(cppOut(cppProg('    int a[3]{4, 5, 6};\n    S u{{5, 6}, 7};\n    cout << a[2] << u.xy[1] << u.k << endl;', 'struct S {\n    int xy[2];\n    int k;\n};')), '667\n');
});

test('ADR-022 例 4：コンストラクタの引数に { } を書く C c{{2, 3}}; は「まだ対応していません」（誤りとしない）', () => {
  const e = cppError(cppProg('    C c{{2, 3}};\n    cout << c.s << endl;', 'struct V {\n    int x;\n    int y;\n};\nclass C {\npublic:\n    C(V v) : s(v.x + v.y) {\n    }\n    int s;\n};'));
  assert.match(e.message, /コンストラクタの引数に \{ … \} を書くこと（c。引数の型の名前を付けて書きます） はまだ対応していません/);
});

// ── ADR-023：static のメンバー（クラスに 1 つだけある変数・オブジェクトなしで呼ぶメンバー関数） ──
const staticPre = 'class Counter {\npublic:\n    Counter() {\n        count++;\n    }\n    static int total() {\n        return count;\n    }\n    static int count;\n};\nint Counter::count = 0;';

test('ADR-023 例 1：static int count; は、オブジェクトでなくクラスに 1 つだけある変数（大域の変数 Counter::count として見せる）', () => {
  const src = cppProg('    Counter a;\n    Counter b;\n    cout << Counter::count << a.count << endl;', staticPre);
  assert.equal(cppOut(src), '22\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const last = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  assert.equal(last.env.at(-1)['Counter::count'], 2);
  assert.equal(Object.keys(last.frameEnvs.at(-1).a.fields).length, 0);   // オブジェクトの中にはない
});

test('ADR-023 例 2：static のメンバー関数 Counter::total() は、オブジェクトなしで呼べ、this がない', () => {
  const src = cppProg('    Counter a;\n    int n = Counter::total();\n    cout << n << endl;', staticPre);
  assert.equal(cppOut(src), '1\n');
  const inTotal = new CDebugger(src, { lang: 'cpp' }).trace.find(e => e.callStack.at(-1)?.name === 'Counter::total');
  assert.ok(inTotal);
  assert.equal('this' in (inTotal.frameEnvs.at(-1) ?? {}), false);
});

test('ADR-023 例 3：クラスの外の定義（int Counter::count = 0;）がないと、g++ のリンクと同じ文面で止める', () => {
  const e = cppError(cppProg('    cout << Counter::count << endl;', 'class Counter {\npublic:\n    static int count;\n};'));
  assert.match(e.message, /static のメンバー Counter::count の定義がありません/);
  assert.equal(e.gcc, "undefined reference to `Counter::count'");
});

test('ADR-023 例 4：static のメンバー関数の中では、オブジェクトのフィールドは使えない（g++ と同じ文面）', () => {
  const e = cppError(cppProg('    cout << C::f() << endl;', 'class C {\npublic:\n    static int f() {\n        return k;\n    }\n    int k;\n};'));
  assert.equal(e.gcc, "invalid use of member 'C::k' in static member function");
});

// ── ADR-024：const の変数・引数・参照・オブジェクトへの代入を止める ──
test('ADR-024 例 1：const int LIMIT = 10; の LIMIT = 20; はコンパイルエラー（gcc と同じ文面）', () => {
  const e = runError(prog('    LIMIT = 20;\n    printf("%d\\n", LIMIT);', 'const int LIMIT = 10;'));
  assert.equal(e.message, 'コンパイルエラー（5行目）: LIMIT は const の変数なので、代入することはできません');
  assert.equal(e.gcc, "assignment of read-only variable 'LIMIT'");
});

test('ADR-024 例 2：const のメンバー関数の中で、自分のフィールドを書き換えるとコンパイルエラー（g++ と同じ文面）', () => {
  const e = cppError(cppProg('    Counter c;\n    cout << c.get() << endl;', 'class Counter {\npublic:\n    int get() const {\n        count++;\n        return count;\n    }\n    int count = 0;\n};'));
  assert.match(e.message, /count は const のメンバー関数の中のフィールド（オブジェクトを書き換えない関数）なので、\+\+ で書き換えることはできません/);
  assert.equal(e.gcc, "increment of member 'Counter::count' in read-only object");
});

test('ADR-024 例 3：const int *p・const char *names[2] の const は指す先なので、p・names[0] を書き換えるのは止めない', () => {
  assert.equal(stdout(prog('    int y = 1;\n    const int *p = &y;\n    p = &y;\n    const char *names[2] = {"a", "b"};\n    names[0] = "c";\n    printf("%d%s\\n", *p, names[0]);')), '1c\n');
});

test('ADR-024 例 4：const の参照の引数 const int &r に代入するとコンパイルエラー（g++ と同じ文面）', () => {
  const e = cppError(cppProg('    int n = 3;\n    reset(n);', 'void reset(const int &r) {\n    r = 0;\n}'));
  assert.match(e.message, /r は const の参照なので、代入することはできません/);
  assert.equal(e.gcc, "assignment of read-only reference 'r'");
});

// ── ADR-025：const の string・vector・map・クラスのオブジェクトを書き換えることを止める ──
test('ADR-025 例 1：const string name の name += "!"・name.push_back(\'!\') はコンパイルエラー（g++ と同じ文面）', () => {
  const e = cppError(cppProg('    const string name = "Alice";\n    name += "!";\n    cout << name << endl;', '#include <string>'));
  assert.match(e.message, /name は const の変数なので、\+= で書き換えることはできません/);
  assert.equal(e.gcc, "no match for 'operator+=' (operand types are 'const std::string' {aka 'const std::__cxx11::basic_string<char>'} and 'const char [2]')");
  const f = cppError(cppProg('    const string name = "Alice";\n    name.push_back(\'!\');', '#include <string>'));
  assert.match(f.message, /name は const の文字列なので、中身を書き換える push_back は使えません/);
  assert.equal(f.gcc, "passing 'const std::string' {aka 'const std::__cxx11::basic_string<char>'} as 'this' argument discards qualifiers [-fpermissive]");
});

test('ADR-025 例 2：const の参照で受け取ったオブジェクトで、const でないメンバー関数を呼ぶとコンパイルエラー（g++ と同じ文面）', () => {
  const pre = 'class Counter {\npublic:\n    void add() {\n        count++;\n    }\n    int get() const {\n        return count;\n    }\nprivate:\n    int count = 0;\n};\nvoid show(const Counter &c) {\n    c.add();\n    cout << c.get() << endl;\n}';
  const e = cppError(cppProg('    Counter c;\n    show(c);', pre));
  assert.match(e.message, /c は const のオブジェクトなので、中身を書き換える add\(\) は使えません（const のオブジェクトで呼べるのは、const を付けたメンバー関数だけです）/);
  assert.equal(e.gcc, "passing 'const Counter' as 'this' argument discards qualifiers [-fpermissive]");
});

test('ADR-025 例 3：const vector<int> v の v[0] = 5;・v.push_back(4); はコンパイルエラー（g++ と同じ文面）', () => {
  const e = cppError(cppProg('    const vector<int> v = {1, 2, 3};\n    v[0] = 5;', '#include <vector>'));
  assert.match(e.message, /v\[0\] は const の vector の要素なので、代入することはできません/);
  assert.equal(e.gcc, "assignment of read-only location 'v.std::vector<int>::operator[](0)'");
  const f = cppError(cppProg('    const vector<int> v = {1, 2, 3};\n    v.push_back(4);', '#include <vector>'));
  assert.equal(f.gcc, "passing 'const std::vector<int>' as 'this' argument discards qualifiers [-fpermissive]");
});

test('ADR-025 例 4：読むだけなら止めない。const のメンバー関数・要素を読む・写してから書き換える・string &r = s;・フィールドの vector の範囲 for', () => {
  const pre = '#include <string>\n#include <vector>\nclass Shelf {\npublic:\n    vector<string> titles;\n    int total() const {\n        int n = 0;\n        for (const string &t : titles) {\n            n += t.size();\n        }\n        return n;\n    }\n};';
  const body = '    Shelf s;\n    s.titles.push_back("C");\n    s.titles.push_back("C++");\n    const Shelf &view = s;\n    const vector<int> v = {1, 2};\n    vector<int> w = v;\n    w.push_back(3);\n    string a = "x";\n    string &r = a;\n    r += "y";\n    cout << view.total() << " " << v[1] << " " << w.size() << " " << a << endl;';
  assert.equal(cppOut(cppProg(body, pre)), '4 2 3 xy\n');
});

// ── ADR-026：const へのポインタの指す先を書き換えることを止める ──
test('ADR-026 例 1：const int *p の *p = 0;・a[i] = 0; はコンパイルエラー（gcc と同じ文面）', () => {
  const e = runError(prog('    int n = 5;\n    reset(&n);', 'void reset(const int *p) {\n    *p = 0;\n}'));
  assert.match(e.message, /\*p は const を指すポインタの先なので、代入することはできません/);
  assert.equal(e.gcc, "assignment of read-only location '*p'");
  const f = runError(prog('    int a[3] = {1, 2, 3};\n    clear(a, 3);', 'void clear(const int *a, int n) {\n    for (int i = 0; i < n; i++) {\n        a[i] = 0;\n    }\n}'));
  assert.equal(f.gcc, "assignment of read-only location '*(a + (sizetype)((long unsigned int)i * 4))'");
  // gcc の書き方に合わせていない添字の式も、止めることは同じ（文面の場所の書き方だけが gcc と違う）
  const g = runError(prog('    int a[3] = {1, 2, 3};\n    rev(a, 3);', 'void rev(const int *a, int n) {\n    for (int i = 0; i < n; i++) {\n        a[n - 1 - i] = i;\n    }\n}'));
  assert.match(g.message, /a\[n - 1 - i\] は const を指すポインタの先なので、代入することはできません/);
});

test('ADR-026 例 2：const struct Point *p の p->x += 1; はコンパイルエラー（gcc と同じ文面）', () => {
  const e = runError(prog('    struct Point pt = {1, 2};\n    moveRight(&pt);', 'struct Point {\n    int x;\n    int y;\n};\nvoid moveRight(const struct Point *p) {\n    p->x += 1;\n}'));
  assert.match(e.message, /p->x は const のオブジェクトのフィールドなので、代入することはできません/);
  assert.equal(e.gcc, "assignment of member 'x' in read-only object");
});

test('ADR-026 例 3：const Counter *c の c->add()（const でないメンバー関数）はコンパイルエラー（g++ と同じ文面）', () => {
  const pre = 'class Counter {\npublic:\n    void add() {\n        count++;\n    }\nprivate:\n    int count = 0;\n};\nvoid show(const Counter *c) {\n    c->add();\n}';
  const e = cppError(cppProg('    Counter c;\n    show(&c);', pre));
  assert.match(e.message, /c は const のオブジェクトを指すポインタなので、中身を書き換える add\(\) は使えません/);
  assert.equal(e.gcc, "passing 'const Counter' as 'this' argument discards qualifiers [-fpermissive]");
});

test('ADR-026 例 4：ポインタそのものは書き換えられる（const char *s の s++・s = "…"）。int *const q は指す先を書き換えられるが、q は書き換えられない', () => {
  const body = '    const char *s = "abc";\n    s++;\n    printf("%s ", s);\n    s = "xyz";\n    int a = 1;\n    int *const q = &a;\n    *q = 7;\n    printf("%s %d\\n", s, a);';
  assert.equal(stdout(prog(body)), 'bc xyz 7\n');
  const e = runError(prog('    int a = 1, b = 2;\n    int *const q = &a;\n    q = &b;'));
  assert.match(e.message, /q は const の変数なので、代入することはできません/);
  assert.equal(e.gcc, "assignment of read-only variable 'q'");
});

// ── ADR-027：const を指すポインタを、const を指さないポインタに入れることを止める ──
test('ADR-027 例 1：const int *p を int *q に入れるとコンパイルエラー（gcc は警告 initialization discards \'const\' qualifier …）', () => {
  const e = runError(prog('    int n = 1;\n    const int *p = &n;\n    int *q = p;\n    *q = 2;'));
  assert.match(e.message, /p は const を指すポインタなので、const の付いていない int \* に入れることはできません（指す先を書き換えられてしまいます。const int \* にします）/);
  assert.equal(e.gcc, "initialization discards 'const' qualifier from pointer target type");
});

test('ADR-027 例 2：const Point *p を、Point * を受け取る関数に渡すとコンパイルエラー（g++ と同じ文面）', () => {
  const pre = 'struct Point {\n    int x, y;\n};\nvoid moveRight(Point *p) {\n    p->x++;\n}\nvoid show(const Point *p) {\n    moveRight(p);\n}';
  const e = cppError(cppProg('    Point pt = {1, 2};\n    show(&pt);', pre));
  assert.match(e.message, /p は const を指すポインタなので、const の付いていない Point \* に渡すことはできません/);
  assert.equal(e.gcc, "invalid conversion from 'const Point*' to 'Point*' [-fpermissive]");
});

test('ADR-027 例 3：const char *msg を strcpy の書き込み先に渡すとコンパイルエラー（gcc は警告 passing argument 1 of \'strcpy\' …）', () => {
  const e = runError(prog('    const char *msg = "hello";\n    char buf[8] = "bye";\n    strcpy(msg, buf);', '#include <string.h>'));
  assert.match(e.message, /msg は const を指すポインタなので、const の付いていない char \* に渡すことはできません/);
  assert.equal(e.gcc, "passing argument 1 of 'strcpy' discards 'const' qualifier from pointer target type");
});

test('ADR-027 例 4：止めない。const を指すポインタを printf・strlen・strcmp・const を指す引数に渡す、const を指すポインタへ入れる・代入する、キャストで外す', () => {
  const pre = '#include <string.h>\nint sum(const int *a, int n) {\n    int s = 0;\n    for (int i = 0; i < n; i++) {\n        s += a[i];\n    }\n    return s;\n}';
  const body = '    int a[2] = {3, 4};\n    const int *p = a;\n    const int *r = p;\n    r = p + 1;\n    r = r - 1;\n    int *back = (int *)r;\n    const char *w = "ab";\n    char buf[4];\n    strcpy(buf, w);\n    printf("%d %d %d %d %s\\n", sum(p, 2), *back, (int)strlen(w), strcmp(w, buf), buf);';
  assert.equal(stdout(prog(body, pre)), '7 3 2 0 ab\n');
});

// ── ADR-028：インタープリター単体（ライブラリ）の結果と値の JSON ──
const libC = () => import('../src/lib/c-interpreter.js');
const libCpp = () => import('../src/lib/cpp-interpreter.js');
const ADR028_EX1 = '#include <stdio.h>\nint main(void) {\n    int a[3] = {1, 2, 3};\n    int *p = &a[1];\n    printf("%d\\n", p[2]);\n    return 0;\n}\n';
const ADR028_EX2 = '#include <stdlib.h>\nint main(void) {\n    int *q = malloc(sizeof(int) * 4);\n    q[0] = 1;\n    return 3;\n}\n';

test('ADR-028 例 1：範囲外の読み出しは UndefinedBehavior:out-of-bounds。宣言のあとの a・p は箱と矢印の JSON（unknown・JS の関数は出ない）', async () => {
  const { run, traceToJSON } = await libC();
  const r = run(ADR028_EX1);
  assert.equal(r.status, 'runtime-error');
  assert.deepEqual(r.error, { type: 'UndefinedBehavior:out-of-bounds', message: "index 3 out of bounds for type 'int [3]'", line: 5, column: 20 });
  const events = traceToJSON(r.trace);
  assert.ok(events.every(e => (e.loc?.line ?? 0) <= 5), 'トレースは 5 行目の読み出しの前まで');
  const after = events.find(e => e.phase === 'exit' && e.nodeType === 'VariableDeclaration' && e.loc.line === 4);
  const vars = after.env[0];
  assert.deepEqual({ ...vars.a, address: undefined }, { type: 'array', elemType: 'int', id: vars.a.id, region: 'stack', address: undefined, items: [1, 2, 3] });
  assert.deepEqual(vars.p.target, { type: 'ref', id: vars.a.id });
  assert.deepEqual([vars.p.type, vars.p.to, vars.p.offset, vars.p.path], ['pointer', 'int', 4, '[1]']);
  assert.deepEqual(after.types, { a: 'int [3]', p: 'int *' });
  const text = JSON.stringify(events);
  assert.doesNotMatch(text, /"unknown"|function \w*\(/);
});

test('ADR-028 例 2：解放し忘れは leaks、main の戻り値は exitCode。q は heap の箱を指すポインタで、箱の番号はどのイベントでも同じ', async () => {
  const { run, traceToJSON } = await libC();
  const r = run(ADR028_EX2);
  assert.equal(r.status, 'ok');
  assert.equal(r.exitCode, 3);
  assert.deepEqual(r.leaks, [{ bytes: 16, line: 3, type: 'int [4]', alloc: 'malloc' }]);
  const qs = traceToJSON(r.trace).map(e => e.env?.[0]?.q).filter(q => q?.type === 'pointer');
  assert.ok(qs.length > 0);
  assert.equal(new Set(qs.map(q => q.target.id)).size, 1, '箱の番号が変わった');
  const last = qs.at(-1);
  assert.deepEqual([last.to, last.offset, last.path, last.target.region, last.target.alloc, last.target.elemType], ['int', 0, '[0]', 'heap', 'malloc', 'int']);
  assert.deepEqual(last.target.items, [1, { type: 'uninit' }, { type: 'uninit' }, { type: 'uninit' }]);
});

test('ADR-028 例 3：例 2 を C++ として動かすと CompileError（g++ と同じ文面）。C では動く', async () => {
  const r = (await libCpp()).run(ADR028_EX2);
  assert.equal(r.status, 'syntax-error');
  assert.equal(r.error.type, 'CompileError');
  assert.equal(r.error.message, "invalid conversion from 'void*' to 'int*' [-fpermissive]");
  assert.equal((await libC()).run(ADR028_EX2).status, 'ok');
});

// ── ADR-029：範囲 for の構造化束縛（台帳 XR-054） ──
const sbProg = (body, pre = '') => `#include <iostream>\n#include <map>\n#include <string>\n#include <vector>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;

test('ADR-029 例 1：for (auto &[name, s] : score) の s を書き換えると map の値が変わる。各回の name・s が変数に出て、s は map の値の参照', () => {
  const src = sbProg('    map<string, int> score;\n    score["bob"] = 70;\n    score["alice"] = 85;\n    for (auto &[name, s] : score) {\n        s += 5;\n    }\n    cout << score["alice"] << " " << score["bob"] << endl;');
  assert.equal(cppOut(src), '90 75\n');
  const dbg = new CDebugger(src, { lang: 'cpp' });
  const binds = dbg.trace.filter(e => e.nodeType === 'LoopBinding' && e.phase === 'exit');
  assert.equal(binds.length, 2);
  const cppVm = createCppProfile({ a: { label: 'a', code: '' } }).valueModel;
  const after = binds.map(e => dbg.trace.indexOf(e) + 1).map(i => dbg.trace[i].frameEnvs.at(-1));
  assert.deepEqual(after.map(v => [cppVm.literal(v.name), cppVm.literal(v.s)]), [['"alice"', '85'], ['"bob"', '70']]);
  const types = binds[0].callStack.at(-1).varTypes;
  assert.deepEqual([types.name, types.s], ['const string &', 'int &']);
});

test('ADR-029 例 2：for (auto [x, y] : pts) は要素の写し。x を書き換えても pts は変わらない。配列の要素も分けられる', () => {
  const pre = 'struct Point {\n    int x;\n    int y;\n};';
  assert.equal(cppOut(sbProg('    vector<Point> pts = {{1, 2}, {3, 4}};\n    for (auto [x, y] : pts) {\n        x = 0;\n        cout << y;\n    }\n    cout << pts[0].x << endl;\n    int g[2][2] = {{1, 2}, {3, 4}};\n    for (auto &[a, b] : g) {\n        b = a;\n    }\n    cout << g[1][1] << endl;', pre)), '241\n3\n');
});

test('ADR-029 例 3：const auto &[k, v] の v に代入するとコンパイルエラー。名前の数が合わない・分けられない要素もコンパイルエラー（g++ と同じ文面）', () => {
  const e1 = cppError(sbProg('    map<string, int> m;\n    for (const auto &[k, v] : m) {\n        v = 2;\n    }'));
  assert.equal(e1.gcc, "assignment of read-only reference 'v'");
  assert.equal(cppError(sbProg('    map<string, int> m;\n    for (auto &[k] : m) {\n    }')).gcc, 'only 1 name provided for structured binding');
  assert.equal(cppError(sbProg('    vector<int> v;\n    for (auto [a, b] : v) {\n    }')).gcc, "cannot decompose non-array non-class type 'int'");
});

test('ADR-029 例 4（ADR-035 で変えた）：範囲 for の外の構造化束縛の宣言 auto [a, b] = p; は動く。関数の外の宣言は「まだ対応していません」', () => {
  assert.equal(cppOut(sbProg('    Point p = {1, 2};\n    auto [a, b] = p;\n    cout << a << b << endl;', 'struct Point {\n    int x;\n    int y;\n};')), '12\n');
  const e = cppError(sbProg('    cout << a << endl;', 'struct Point {\n    int x;\n    int y;\n};\nPoint p = {1, 2};\nauto [a, b] = p;'));
  assert.equal(unsupportedOf(e), 'structured binding declarations outside functions or with static is not supported yet');
  // private のフィールド・基底クラスのあるクラスを範囲 for で分けることもまだ
  const pre = 'class Box {\n    int w;\npublic:\n    int h;\n};';
  assert.equal(unsupportedOf(cppError(sbProg('    vector<Box> v;\n    for (auto &[w, h] : v) {\n    }', pre))), 'structured bindings of classes with base classes or non-public members are not supported yet');
});

// ── ADR-030：エンジンの抜け（インタープリター単体 0.1.0 の Known Limitations で見つけたもの） ──
const unsupportedOf = (e) => { assert.equal(e.unsupported, true, e.message); return e.gcc ?? e.english; };

test('ADR-030 例 1：本物にある標準の関数（isblank・sinf・stable_sort）を呼ぶと「まだ対応していません」（「宣言されていません」と言わない）', () => {
  const c = runError(prog('    int b = isblank(32);\n    float f = sinf(1.0f);', '#include <ctype.h>\n#include <math.h>'));
  assert.equal(unsupportedOf(c), "'isblank' exists in C, but it is not supported yet");
  assert.match(c.message, /isblank は C にはありますが、このツールはまだ対応していません/);
  // find は ADR-038、find_if は ADR-045 で動くようにした
  const cpp = cppError(sbProg('    vector<int> v = {2, 1};\n    stable_sort(v.begin(), v.end());', '#include <algorithm>'));
  assert.equal(unsupportedOf(cpp), "'stable_sort' exists in C++, but it is not supported yet");
  // std:: を付けても同じ（「std のメンバーでない」と言わない。ADR-038 の作業で見つけた）
  assert.equal(unsupportedOf(cppError('#include <algorithm>\n#include <vector>\nint main() {\n    std::vector<int> v = {2, 1};\n    std::stable_sort(v.begin(), v.end());\n    return 0;\n}\n')), "'std::stable_sort' exists in C++, but it is not supported yet");
  // 呼ばない名前の書き間違い（宣言していない変数）は、これまでどおり「宣言されていません」
  assert.equal(runError(prog('    int n = count + 1;')).gcc, "'count' undeclared (first use in this function)");
});

test('ADR-030 例 2：std::out_of_range e("bad");・FILE *fp・可変長引数の関数・可変個のテンプレートは「まだ対応していません」（型の誤り・宣言されていない・引数の数が違う、と言わない）。auto it = v.begin(); は ADR-038 で動くようにした', () => {
  assert.equal(unsupportedOf(cppError(sbProg('    std::out_of_range e("bad");', '#include <stdexcept>'))), 'an exception object as a variable is not supported yet');
  assert.equal(unsupportedOf(runError(prog('    FILE *fp = fopen("a.txt", "r");'))), 'file input/output (FILE) is not supported yet');
  // 可変長引数の関数を書くこと：C は ADR-031、C++ のふつうの関数は ADR-032 で動くようにした。メンバー関数の ... はまだ
  assert.equal(unsupportedOf(cppError('struct A {\n    int f(int n, ...) {\n        return n;\n    }\n};\nint main() {\n    A a;\n    return a.f(1, 2);\n}\n')), 'a variadic member function is not supported yet');
  assert.equal(unsupportedOf(cppError(sbProg('', 'template <typename... T>\nvoid f(T... xs) {\n}'))), 'variadic templates are not supported yet');
  // 使える形は変わらない：sort(v.begin(), v.end())・throw out_of_range("…")・catch
  assert.equal(cppOut(sbProg('    vector<int> v = {3, 1};\n    sort(v.begin(), v.end());\n    try {\n        throw out_of_range("bad");\n    } catch (out_of_range &e) {\n        cout << v[0] << e.what() << endl;\n    }', '#include <algorithm>\n#include <stdexcept>')), '1bad\n');
});

test('ADR-030 例 3：for (auto &p : m) の p.first = …（map のキーの書き換え）はコンパイルエラー（g++ と同じ文面）', () => {
  assert.equal(cppError(sbProg('    map<int, int> m;\n    for (auto &p : m) {\n        p.first = 2;\n    }')).gcc, "assignment of read-only member 'std::pair<const int, int>::first'");
  assert.equal(cppError(sbProg('    map<string, int> m;\n    for (auto &p : m) {\n        p.first = "b";\n    }')).gcc, "no match for 'operator=' (operand types are 'const std::__cxx11::basic_string<char>' and 'const char [2]')");
  assert.equal(cppOut(sbProg('    map<string, int> m;\n    m["a"] = 1;\n    for (auto &p : m) {\n        p.second = 5;\n    }\n    cout << m["a"] << endl;')), '5\n');
});

// ── ADR-031：C の可変長引数（<stdarg.h>） ──
/** 可変長引数の関数 sum と、それを呼ぶ main */
const VA_SUM = '#include <stdio.h>\n#include <stdarg.h>\n\nint sum(int n, ...) {\n    va_list ap;\n    va_start(ap, n);\n    int s = 0;\n    for (int i = 0; i < n; i++) {\n        s += va_arg(ap, int);\n    }\n    va_end(ap);\n    return s;\n}\n\nint main(void) {\n    int total = sum(3, 10, 20, 30);\n    printf("%d\\n", total);\n    return 0;\n}\n';
const vaFn = (ret, params, body, call, pre = '') => `#include <stdio.h>\n#include <stdarg.h>\n${pre}${ret} f(${params}) {\n    va_list ap;\n${body}\n}\nint main(void) {\n${call}\n    return 0;\n}\n`;

test('ADR-031 例 1：可変長引数の関数（int sum(int n, ...)）を書いて呼べる（gcc と同じ出力）', () => {
  assert.equal(stdout(VA_SUM), '60\n');
  // double・文字列・格上げ（char → int、float → double）・va_copy・関数へのポインタ越しの呼び出し
  assert.equal(stdout(vaFn('double', 'int n, ...', '    va_start(ap, n);\n    double s = 0;\n    for (int i = 0; i < n; i++) {\n        s += va_arg(ap, double);\n    }\n    va_end(ap);\n    return s;',
    '    float x = 1.5f;\n    printf("%.1f\\n", f(2, 2.0, x));')), '3.5\n');
  assert.equal(stdout(vaFn('void', 'const char *a, ...', '    va_start(ap, a);\n    char *b = va_arg(ap, char *);\n    int c = va_arg(ap, int);\n    va_end(ap);\n    printf("%s %s %c\\n", a, b, c);',
    '    char ch = \'!\';\n    f("hello", "world", ch);')), 'hello world !\n');
  assert.equal(stdout(vaFn('int', 'int n, ...', '    va_list bp;\n    va_start(ap, n);\n    va_copy(bp, ap);\n    int a = va_arg(ap, int);\n    int b = va_arg(bp, int);\n    va_end(bp);\n    va_end(ap);\n    return a + b;',
    '    int (*p)(int, ...) = f;\n    printf("%d\\n", p(1, 21));')), '42\n');
  // 符号だけが違う整数（値が両方に入る）・void * と char * は読める（C17 7.16.1.1）
  assert.equal(stdout(vaFn('void', 'int n, ...', '    va_start(ap, n);\n    unsigned u = va_arg(ap, unsigned);\n    void *v = va_arg(ap, void *);\n    va_end(ap);\n    printf("%u %s\\n", u, (char *)v);',
    '    f(2, 5, "abc");')), '5 abc\n');
});

test('ADR-031 例 2：画面では、呼ばれた関数のフレームに ... の箱（渡された値）が見え、va_list はその次に読む要素を指す', () => {
  // 止まった時点の値は、その行を実行した後のもの
  const stops = stopsWithVars(VA_SUM).filter(x => x.fn === 'sum');
  const last = (line) => stops.filter(x => x.line === line).at(-1).vars;
  // 関数に入ったところから ... が見える（引数と同じ）。宣言した ap は、va_start の前は ?
  assert.deepEqual(stops[0].vars, { n: '3', '...': '10,20,30' });
  assert.equal(last(5).ap, '?');
  assert.equal(last(6).ap, '&...[0]');   // va_start：... の先頭
  // va_arg のたびに次の要素へ。最後は ... の 1 つ先
  assert.equal(stops.filter(x => x.line === 9).map(x => x.vars.ap).join(' '), '&...[1] &...[2] &...[3]');
  assert.equal(last(11).ap, '?');   // va_end の後は使えない（?）
  // メモリのビュー：... は配列の箱（フレームの中）。ap は次に読むマスへの矢印。配列のビュー：... のマスの下に ap の印
  const dbg = new CDebugger(VA_SUM);
  let ev;
  while (!dbg.humanStep().done) {
    ev = dbg.getCurrentEvent();
    if (ev.loc.line === 9 && vm.literal(ev.frameEnvs.at(-1).ap) === '&...[1]') break;
  }
  const v = ev.frameEnvs.at(-1);
  assert.deepEqual(v['...'].map(x => vm.literal(x)), ['10', '20', '30']);
  assert.equal(vm.inFrame(v['...']), true);
  assert.deepEqual(vm.pointer(v.ap), { target: v['...'], key: 1 });
  assert.deepEqual(vm.arrayView(v.ap), { array: v['...'], index: 1 });
  // 変数のビューの型の欄：渡された値の型の並び
  assert.equal(ev.callStack.at(-1).varTypes['...'], 'int, int, int');
  assert.equal(ev.callStack.at(-1).varTypes.ap, 'va_list');
});

test('ADR-031 例 3：va_arg・va_start・va_end の使い方の誤り（未定義動作）を止めて説明する', () => {
  const ub = (src) => runError(src).cause;
  const over = ub(vaFn('int', 'int n, ...', '    va_start(ap, n);\n    int a = va_arg(ap, int);\n    int b = va_arg(ap, int);\n    va_end(ap);\n    return a + b;', '    f(1, 5);'));
  assert.equal(over.kind, 'out-of-bounds');
  assert.match(over.message, /va_arg で 2 個目の値を読もうとしましたが、\.\.\. に渡された値は 1 個です/);
  assert.equal(over.english, 'va_arg reads argument 2, but only 1 variadic argument was passed');
  const type = ub(vaFn('int', 'int n, ...', '    va_start(ap, n);\n    int a = va_arg(ap, int);\n    va_end(ap);\n    return a;', '    f(1, 2.5);'));
  assert.equal(type.kind, 'other');
  assert.match(type.message, /\.\.\. の 1 個目に渡された値は double ですが、va_arg で int として読もうとしました/);
  const small = ub(vaFn('int', 'int n, ...', '    va_start(ap, n);\n    unsigned char c = va_arg(ap, unsigned char);\n    va_end(ap);\n    return c;', '    f(1, 65);'));
  assert.match(small.message, /unsigned char の値は \.\.\. に渡すと int になるので、va_arg には int を書きます/);
  const noEnd = ub(vaFn('int', 'int n, ...', '    va_start(ap, n);\n    return va_arg(ap, int);', '    f(1, 5);'));
  assert.equal(noEnd.english, "function 'f' returns without va_end on 'ap'");
  assert.equal(noEnd.loc.line, 6);
  const before = ub(vaFn('int', 'int n, ...', '    return va_arg(ap, int);', '    f(1, 5);'));
  assert.equal(before.kind, 'uninit');
  assert.equal(before.english, "va_list 'ap' used without va_start");
});

test('ADR-031 例 4：書き方の誤りは gcc と同じ文面で止める', () => {
  assert.equal(runError(vaFn('int', 'int n', '    va_start(ap, n);\n    va_end(ap);\n    return n;', '    f(1);')).gcc, "'va_start' used in function with fixed arguments");
  assert.equal(runError(vaFn('int', 'int a, int b, ...', '    va_start(ap, a);\n    va_end(ap);\n    return a;', '    f(1, 2);')).gcc, "second parameter of 'va_start' not last named argument");
  assert.equal(runError(vaFn('int', 'int n, ...', '    va_start(ap, n);\n    char c = va_arg(ap, char);\n    va_end(ap);\n    return c;', '    f(1, 2);')).gcc, "'char' is promoted to 'int' when passed through '...'");
  assert.equal(runError(vaFn('int', 'int n, ...', '    va_list bp;\n    va_start(ap, n);\n    bp = ap;\n    va_end(ap);\n    return n;', '    f(1, 2);')).gcc, 'assignment to expression with array type');
  assert.equal(runError('#include <stdio.h>\nint f(...) {\n    return 0;\n}\nint main(void) {\n    return f(1);\n}\n').gcc, "ISO C requires a named argument before '...' before C2X");
});

test('ADR-031 例 5：まだ対応していないもの（C++ の可変長引数・vprintf・va_list を受け取る関数・構造体を ... に渡す）', () => {
  assert.equal(unsupportedOf(runError(vaFn('void', 'const char *fmt, ...', '    va_start(ap, fmt);\n    vprintf(fmt, ap);\n    va_end(ap);', '    f("%d\\n", 1);'))), "'vprintf' exists in C, but it is not supported yet");
  assert.equal(unsupportedOf(runError('#include <stdarg.h>\nint first(va_list ap) {\n    return va_arg(ap, int);\n}\nint main(void) {\n    return 0;\n}\n')), 'a function taking or returning a va_list is not supported yet');
  assert.equal(unsupportedOf(runError(vaFn('int', 'int n, ...', '    return n;', '    struct P p = {1};\n    f(1, p);', 'struct P {\n    int x;\n};\n'))), 'passing a struct as a variadic argument is not supported yet');
  // C++ の <cstdarg> は ADR-032 で動くようにした。ラムダ式の ... はまだ
  assert.equal(unsupportedOf(cppError('#include <cstdarg>\nint main() {\n    auto f = [](int n, ...) {\n        return n;\n    };\n    return f(1, 2);\n}\n')), 'a variadic lambda is not supported yet');
});

test('ADR-031 例 6：インタープリター単体の JSON では、... は配列、va_list はその要素を指すポインタ（typeName は va_list）', async () => {
  const C = await import('../src/lib/c-interpreter.js');
  const r = C.run(VA_SUM);
  assert.equal(r.status, 'ok');
  const dbg = new CDebugger(VA_SUM);
  let ev;
  while (!dbg.humanStep().done) { ev = dbg.getCurrentEvent(); if (ev.loc.line === 6) break; }
  const v = ev.frameEnvs.at(-1);
  assert.equal(C.typeName(v.ap), 'va_list');
  assert.equal(C.repr(v.ap), '&...[0]');
  const j = C.toJSON(v['...']);
  assert.equal(j.type, 'array');
  assert.deepEqual(j.items, [10, 20, 30]);
  assert.equal(C.toJSON(v.ap).type, 'pointer');
});

// ── ADR-032：C++ の可変長引数（<cstdarg>） ──
/** C++ の可変長引数の関数 f と、それを呼ぶ main */
const vaCpp = (ret, params, body, call, pre = '') => `#include <iostream>\n#include <cstdarg>\nusing namespace std;\n${pre}${ret} f(${params}) {\n    va_list ap;\n${body}\n}\nint main() {\n${call}\n    return 0;\n}\n`;
const VA_SUM_CPP = vaCpp('int', 'int n, ...', '    va_start(ap, n);\n    int s = 0;\n    for (int i = 0; i < n; i++) {\n        s += va_arg(ap, int);\n    }\n    va_end(ap);\n    return s;', '    int total = f(3, 10, 20, 30);\n    cout << total << endl;');

test('ADR-032 例 1：C++ でも可変長引数の関数（<cstdarg>）を書いて呼べる（g++ と同じ出力）', () => {
  assert.equal(cppOut(VA_SUM_CPP), '60\n');
  // std::va_list・nullptr で終わる文字列の並び（nullptr は void * として渡る）
  assert.equal(cppOut(vaCpp('string', 'const char *first, ...', '    va_start(ap, first);\n    string r = first;\n    const char *p = va_arg(ap, const char *);\n    while (p != nullptr) {\n        r += p;\n        p = va_arg(ap, const char *);\n    }\n    va_end(ap);\n    return r;',
    '    cout << f("a", "b", "c", nullptr) << endl;', '#include <string>\n')), 'abc\n');
  assert.equal(cppOut(vaCpp('double', 'int n, ...', '    std::va_list bp;\n    va_start(bp, n);\n    double d = va_arg(bp, double);\n    va_end(bp);\n    return d;', '    float x = 0.5f;\n    cout << f(1, x) << endl;')), '0.5\n');
  // bool・char・参照の変数は int として渡る。C++ では int f(...) も書ける
  assert.equal(cppOut(vaCpp('int', 'int n, ...', '    va_start(ap, n);\n    int a = va_arg(ap, int);\n    int b = va_arg(ap, int);\n    int c = va_arg(ap, int);\n    va_end(ap);\n    return a + b + c;',
    "    bool t = true;\n    char ch = 'A';\n    int k = 100;\n    int &r = k;\n    cout << f(3, t, ch, r) << endl;")), '166\n');
  assert.equal(cppOut('#include <iostream>\nusing namespace std;\nint any(...) {\n    return 7;\n}\nint main() {\n    cout << any(1, 2.0) << endl;\n    return 0;\n}\n'), '7\n');
});

test('ADR-032 例 2：画面の見え方は C と同じ（呼ばれた関数のフレームに ... の箱、va_list はその次に読む要素を指す）', () => {
  const dbg = new CDebugger(VA_SUM_CPP, { lang: 'cpp' });
  let ev;
  while (!dbg.humanStep().done) {
    ev = dbg.getCurrentEvent();
    if (ev.callStack.at(-1)?.name === 'f' && ev.frameEnvs.at(-1).ap && vm.literal(ev.frameEnvs.at(-1).ap) === '&...[1]') break;
  }
  const v = ev.frameEnvs.at(-1);
  assert.deepEqual(v['...'].map(x => vm.literal(x)), ['10', '20', '30']);
  assert.deepEqual(vm.pointer(v.ap), { target: v['...'], key: 1 });
  assert.equal(ev.callStack.at(-1).varTypes['...'], 'int, int, int');
  assert.equal(ev.callStack.at(-1).varTypes.ap, 'va_list');
});

test('ADR-032 例 3：使い方の誤り（未定義動作）は C と同じく止めて説明し、書き方の誤りは g++ と同じ文面で止める', () => {
  const over = cppError(vaCpp('int', 'int n, ...', '    va_start(ap, n);\n    int a = va_arg(ap, int);\n    int b = va_arg(ap, int);\n    va_end(ap);\n    return a + b;', '    f(1, 5);')).cause;
  assert.equal(over.english, 'va_arg reads argument 2, but only 1 variadic argument was passed');
  const np = cppError(vaCpp('int', 'int n, ...', '    va_start(ap, n);\n    int *p = va_arg(ap, int *);\n    va_end(ap);\n    return p == nullptr;', '    f(1, nullptr);')).cause;
  assert.equal(np.english, "va_arg reads type 'int *', but argument 1 passed through '...' has type 'void *'");
  assert.equal(cppError(vaCpp('int', 'int n, ...', '    va_list bp;\n    va_start(ap, n);\n    bp = ap;\n    va_end(ap);\n    return n;', '    f(1, 2);')).gcc, 'invalid array assignment');
  assert.equal(cppError(vaCpp('int', 'int n, ...', '    va_start(ap, n);\n    va_list bp = ap;\n    va_end(ap);\n    return n;', '    f(1, 2);')).gcc, 'array must be initialized with a brace-enclosed initializer');
  assert.equal(cppError(vaCpp('int', 'int n, ...', '    int x = 0;\n    va_start(x, n);\n    return n;', '    f(1, 2);')).gcc, "invalid conversion from 'int' to '__va_list_tag*' [-fpermissive]");
  assert.equal(cppError(vaCpp('int', 'int n, ...', '    va_start(ap, n);\n    char c = va_arg(ap, char);\n    va_end(ap);\n    return c;', '    f(1, 2);')).gcc, "'char' is promoted to 'int' when passed through '...'");
});

test('ADR-032 例 4：まだ対応していないもの（string などを ... に渡す・メンバー関数・ラムダ式・関数テンプレートの ...・同じ名前の関数を並べる）', () => {
  assert.equal(unsupportedOf(cppError(vaCpp('int', 'int n, ...', '    return n;', '    string s = "a";\n    f(1, s);', '#include <string>\n'))), "passing a 'string' as a variadic argument is not supported yet");
  assert.equal(unsupportedOf(cppError('template <class T>\nT f(T a, ...) {\n    return a;\n}\nint main() {\n    return f(2, 3);\n}\n')), 'a variadic function template is not supported yet');
  assert.equal(unsupportedOf(cppError('int f(int n, ...) {\n    return n;\n}\nint f(int a, int b) {\n    return a + b;\n}\nint main() {\n    return f(1, 2);\n}\n')), 'overloading a variadic function is not supported yet');
});

test('ADR-032 例 5：インタープリター単体（cpp-interpreter）でも、... は配列、va_list はその要素を指すポインタ', async () => {
  const L = await libCpp();
  const r = L.run(VA_SUM_CPP);
  assert.equal(r.status, 'ok');
  const dbg = new CDebugger(VA_SUM_CPP, { lang: 'cpp' });
  let ev;
  while (!dbg.humanStep().done) { ev = dbg.getCurrentEvent(); if (ev.loc.line === 7 && ev.callStack.at(-1)?.name === 'f') break; }
  const v = ev.frameEnvs.at(-1);
  assert.equal(L.typeName(v.ap), 'va_list');
  assert.deepEqual(L.toJSON(v['...']).items, [10, 20, 30]);
});


// ── ADR-033：pair（<utility>）と、式の中の { }・emplace_back ──

const PAIR_CPP = `#include <iostream>
#include <utility>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;
pair<int, int> divmod(int a, int b) {
    return {a / b, a % b};
}
int main() {
    pair<int, int> q = divmod(17, 5);
    cout << q.first << " " << q.second << endl;
    vector<pair<int, string>> v;
    v.push_back({3, "c"});
    v.push_back(make_pair(1, "z"));
    v.emplace_back(1, "a");
    sort(v.begin(), v.end());
    for (const auto& e : v) {
        cout << e.first << e.second << " ";
    }
    cout << endl;
    return 0;
}
`;
const pairMain = (body) => `#include <iostream>\n#include <utility>\n#include <vector>\n#include <string>\nusing namespace std;\nint main() {\n${body}\n    return 0;\n}\n`;

test('ADR-033 例 1：pair・make_pair・{ } で返す・push_back({ })・emplace_back・比べ方の関数を渡さない sort が動く（g++ と同じ出力）', () => {
  assert.equal(cppOut(PAIR_CPP), '3 2\n1a 1z 3c \n');
  // 型の違う pair へは first・second を変換して入れる。比べる演算は <utility> の定義どおり（NaN でも本物と同じ）
  assert.equal(cppOut(pairMain('    pair<string, int> d = make_pair("alice", 85);\n    d = {"carol", 90};\n    pair<int, int> x(1, 9), y(2, 0);\n    cout << d.first << d.second << (x < y) << (x == make_pair(1, 9)) << (y >= x) << endl;')), 'carol90111\n');
  assert.equal(cppOut(pairMain('    pair<double, int> n(0.0 / 0.0, 1), m(1.0, 2);\n    cout << (n < m) << (m < n) << (n == n) << endl;')), '100\n');
});

test('ADR-033 例 2：pair は構造体と同じに見える（型の欄は pair<int, int>）。宣言しただけでも first・second は 0', () => {
  const dbg = new CDebugger(PAIR_CPP, { lang: 'cpp' });
  let ev;
  while (!dbg.humanStep().done) ev = dbg.getCurrentEvent();
  const frame = ev.callStack.at(-1);
  assert.equal(frame.varTypes.q, 'pair<int, int>');
  assert.equal(frame.varTypes.v, 'vector<pair<int, string>>');
  const q = ev.frameEnvs.at(-1).q;
  assert.deepEqual([vm.literal(q.fields.first), vm.literal(q.fields.second)], ['3', '2']);
  const z = new CDebugger(pairMain('    pair<int, int> z;\n    z.first = 5;'), { lang: 'cpp' });
  let zv;
  while (!z.humanStep().done) { const e = z.getCurrentEvent(); if (e.frameEnvs.at(-1)?.z) { zv = e.frameEnvs.at(-1).z; break; } }
  assert.deepEqual([vm.literal(zv.fields.first), vm.literal(zv.fields.second)], ['0', '0']);
});

test('ADR-033 例 3：pair の書き方の誤りは g++ と同じ文面で止める', () => {
  assert.equal(cppError(pairMain('    pair<int, int> p(1, 2);\n    cout << p << endl;')).gcc, "no match for 'operator<<' (operand types are 'std::ostream' {aka 'std::basic_ostream<char>'} and 'std::pair<int, int>')");
  assert.equal(cppError(pairMain('    pair<int, int> p(1);')).gcc, "no matching function for call to 'std::pair<int, int>::pair(int)'");
  assert.equal(cppError(pairMain('    pair<string, int> p = make_pair(1, 2);')).gcc, "conversion from 'pair<int,[...]>' to non-scalar type 'pair<std::__cxx11::basic_string<char>,[...]>' requested");
  // コンストラクタのない構造体の emplace_back(1, 2)：g++（C++17）の最初のエラーは標準ライブラリの中なので、tests/cpp-compile-errors では比べられない
  assert.equal(cppError(pairMain('    struct P { int a; int b; };\n    vector<P> v;\n    v.emplace_back(1, 2);')).gcc, 'new initializer expression list treated as compound expression [-fpermissive]');
});

test('ADR-033 例 4：まだ対応していないもの（p.swap(q)・get<0>(p)・< > を書かない pair・vector を持つ pair の比べ）', () => {
  assert.equal(unsupportedOf(cppError(pairMain('    pair<int, int> p(1, 2), q(3, 4);\n    p.swap(q);'))), 'std::pair::swap is not supported yet');
  assert.equal(unsupportedOf(cppError(pairMain('    pair<int, int> p(1, 2);\n    cout << get<0>(p) << endl;'))), 'std::get is not supported yet');
  assert.equal(unsupportedOf(cppError(pairMain('    pair p(1, 2);'))), "class template argument deduction for 'pair' is not supported yet");
  assert.equal(unsupportedOf(cppError(pairMain('    pair<int, vector<int>> p, q;\n    cout << (p < q) << endl;'))), "comparison of 'std::pair<int, std::vector<int> >' is not supported yet");
});

// ── ADR-034：queue・stack・priority_queue・set ──
const ADAPTER_CPP = `#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    queue<int> q;
    q.push(1);
    q.push(2);
    q.push(3);
    while (!q.empty()) {
        cout << q.front() << " ";
        q.pop();
    }
    cout << endl;
    stack<char> s;
    for (char c : string("(())")) {
        if (c == '(') s.push(c); else s.pop();
    }
    cout << s.empty() << endl;
    priority_queue<int> pq;
    int xs[] = {5, 1, 4};
    for (int x : xs) pq.push(x);
    while (!pq.empty()) {
        cout << pq.top() << " ";
        pq.pop();
    }
    cout << endl;
    set<int> seen = {5, 3, 5, 1};
    seen.insert(4);
    for (int x : seen) cout << x << " ";
    cout << endl;
    return 0;
}
`;
const adapterMain = (body) => `#include <iostream>\n#include <queue>\n#include <stack>\n#include <set>\n#include <vector>\n#include <functional>\nusing namespace std;\nint main() {\n${body}\n    return 0;\n}\n`;

test('ADR-034 例 1：queue・stack・priority_queue・set が動く（g++ と同じ出力）', () => {
  assert.equal(cppOut(ADAPTER_CPP), '1 2 3 \n1\n5 4 1 \n1 3 4 5 \n');
});

test('ADR-034 例 2：並びは本物の中身の順（priority_queue はヒープの配列の順、stack は右端が上、set は比べ方の順）。型の欄は宣言の型', () => {
  const src = adapterMain([
    '    priority_queue<int> pq;', '    int xs[] = {5, 1, 4, 2, 3};', '    for (int x : xs) pq.push(x);',
    '    queue<int> q;', '    q.push(1);', '    q.push(2);', '    q.push(3);', '    q.pop();',
    '    stack<int> st;', '    st.push(1);', '    st.push(2);', '    st.push(3);',
    '    set<int> s = {5, 3, 5, 1};', '    priority_queue<int, vector<int>, greater<int>> mq;', '    mq.push(2);', '    mq.push(1);',
  ].join('\n'));
  const dbg = new CDebugger(src, { lang: 'cpp' });
  let ev;
  while (!dbg.humanStep().done) ev = dbg.getCurrentEvent();
  const env = ev.frameEnvs.at(-1), types = ev.callStack.at(-1).varTypes;
  const items = (v) => vm.entries(v).map(([, x]) => vm.literal(x));
  assert.deepEqual(items(env.pq), ['5', '3', '4', '1', '2']);
  assert.deepEqual(items(env.q), ['2', '3']);
  assert.deepEqual(items(env.st), ['1', '2', '3']);
  assert.deepEqual(items(env.s), ['1', '3', '5']);
  assert.deepEqual(items(env.mq), ['1', '2']);
  assert.equal(vm.kind(env.pq), 'sequence');
  assert.deepEqual([types.pq, types.q, types.st, types.s, types.mq], ['priority_queue<int>', 'queue<int>', 'stack<int>', 'set<int>', 'priority_queue<int, vector<int>, greater<int>>']);
});

test('ADR-034 例 3：queue などの書き方の誤りは g++ と同じ文面で止める', () => {
  assert.equal(cppError(adapterMain('    queue<int> q;\n    cout << q[0] << endl;')).gcc, "no match for 'operator[]' (operand types are 'std::queue<int>' and 'int')");
  assert.equal(cppError(adapterMain('    queue<int> q;\n    for (int x : q) {\n        cout << x;\n    }')).gcc, "no matching function for call to 'begin(std::queue<int>&)'");
  assert.equal(cppError(adapterMain('    queue<int> q;\n    cout << q.top() << endl;')).gcc, "'class std::queue<int>' has no member named 'top'");
});

test('ADR-034 例 4：空の queue の pop・空の stack の top・空の priority_queue の top は、未定義動作として止めて説明する', () => {
  const e = cppError(adapterMain('    queue<int> q;\n    q.pop();'));
  assert.equal(e.cause?.kind, 'out-of-bounds');
  assert.match(e.message, /空の queue の pop を使おうとしました（使う前に empty\(\) で確かめます）/);
  assert.match(cppError(adapterMain('    stack<int> s;\n    cout << s.top() << endl;')).message, /空の stack の top/);
  assert.match(cppError(adapterMain('    priority_queue<int> pq;\n    cout << pq.top() << endl;')).message, /空の priority_queue の top/);
});

test('ADR-034 例 5：まだ対応していないもの（s.equal_range・q.swap）。operator< を書いた構造体・自分で書いた比べ方の型は ADR-036、構造化束縛の宣言は ADR-035、s.find は ADR-038 で動くようにした', () => {
  assert.equal(unsupportedOf(cppError(adapterMain('    set<int> s;\n    auto r = s.equal_range(1);'))), "the std::set member function 'equal_range' exists in C++, but it is not supported yet");
  assert.equal(cppOut(adapterMain('    set<int> s = {1};\n    if (s.find(1) != s.end()) {\n        cout << 1 << endl;\n    }')), '1\n');
  assert.equal(unsupportedOf(cppError(adapterMain('    queue<int> q, r;\n    q.swap(r);'))), "the std::queue member function 'swap' exists in C++, but it is not supported yet");
  assert.equal(cppOut(adapterMain('    struct Node {\n        int d;\n        bool operator<(const Node &o) const { return d < o.d; }\n    };\n    priority_queue<Node> pq;\n    pq.push({3});\n    pq.push({5});\n    cout << pq.top().d << endl;')), '5\n');
  assert.equal(cppOut(adapterMain('    struct Cmp {\n        bool operator()(int a, int b) const { return a > b; }\n    };\n    priority_queue<int, vector<int>, Cmp> pq;\n    pq.push(3);\n    pq.push(1);\n    cout << pq.top() << endl;')), '1\n');
  // auto [d, u] = pq.top(); は ADR-035 で動くようにした
  assert.equal(cppOut(adapterMain('    priority_queue<pair<int, int>> pq;\n    pq.push({1, 2});\n    auto [d, u] = pq.top();\n    cout << d << u << endl;')), '12\n');
});

// ADR-035：範囲 for の外の構造化束縛の宣言
const sbDeclEx1 = `#include <iostream>
#include <queue>
#include <string>
#include <utility>
#include <functional>
using namespace std;
struct Point {
    int x;
    int y;
};
pair<int, int> divmod(int a, int b) {
    return {a / b, a % b};
}
pair<int, string> lookup(int id) {
    return {id * 10, "item"};
}
int main() {
    auto [q, r] = divmod(17, 5);
    cout << q << " " << r << endl;
    pair<int, string> p(1, "a");
    auto [n, s] = p;
    n = 5;
    s += "b";
    auto &[first, second] = p;
    first = 7;
    cout << n << s << " " << p.first << endl;
    const auto &[price, name] = lookup(3);
    cout << price << name << endl;
    Point pt = {3, 4};
    auto &[x, y] = pt;
    x = 9;
    cout << pt.x << " " << y << endl;
    return 0;
}
`;

test('ADR-035 例 1：auto [q, r] = f();・auto [n, s] = p;（写し）・auto &[first, second] = p;（参照）・const auto &[price, name] = f();・構造体を分けられる', () => {
  assert.equal(cppOut(sbDeclEx1), '3 2\n5ab 7\n30item\n9 4\n');
});

test('ADR-035 例 2：名前は宣言の行を実行した後に main のフレームに現れる。写しは元の型、auto & の名前は参照（int &）', () => {
  const dbg = new CDebugger(sbDeclEx1, { lang: 'cpp' });
  let ev;
  while (!dbg.humanStep().done) ev = dbg.getCurrentEvent();
  const env = ev.frameEnvs.at(-1), types = ev.callStack.at(-1).varTypes;
  assert.equal(vm.literal(env.n), '5');
  assert.equal(types.n, 'int');
  assert.equal(types.s, 'string');
  assert.equal(vm.literal(env.s), '"ab"');
  assert.equal(types.first, 'int &');
  const pq = adapterMain('    priority_queue<pair<int, int>> pq;\n    pq.push({1, 2});\n    auto [d, u] = pq.top();\n    cout << d << u << endl;');
  const d2 = new CDebugger(pq, { lang: 'cpp' });
  const seen = [];
  for (let r = d2.humanStep(); !r.done; r = d2.humanStep()) {
    const e = d2.getCurrentEvent();
    seen.push([e.loc.line, 'd' in (e.frameEnvs.at(-1) ?? {})]);
  }
  // 止まるのは文を実行した後（ふつうの変数と同じ）：10 行目の後ではまだなく、11 行目（宣言）の後に現れる
  assert.ok(seen.some(([line, has]) => line === 10 && !has), JSON.stringify(seen));
  assert.ok(seen.filter(([line]) => line < 11).every(([, has]) => !has), JSON.stringify(seen));
  assert.ok(seen.some(([line, has]) => line === 11 && has), JSON.stringify(seen));
});

test('ADR-035 例 3：構造化束縛の宣言の書き方の誤りは g++ と同じ文面で止める', () => {
  const pre = 'pair<int, int> f() {\n    return {1, 2};\n}';
  assert.equal(cppError(sbProg('    auto &[a, b] = f();\n    cout << a << b;', '#include <utility>\n' + pre)).gcc, "cannot bind non-const lvalue reference of type 'std::pair<int, int>&' to an rvalue of type 'std::pair<int, int>'");
  assert.equal(cppError(sbProg('    auto [a, b];')).gcc, "expected initializer before ';' token");
  assert.equal(cppError(sbProg('    pair<int, int> p(1, 2);\n    const auto [a, b] = p;\n    b = 3;')).gcc, "assignment of read-only reference 'b'");
});

test('ADR-035 例 4：構造化束縛の名前をどれも使わないと、g++ と同じく注意する', () => {
  const src = sbProg('    pair<int, int> p(1, 2);\n    auto [a, b] = p;', '#include <utility>');
  const lines = (lang) => new CDebugger(src, { lang: 'cpp', noticeLang: lang }).consoleLogs.filter(l => l.level === 'warn').map(l => l.text);
  assert.deepEqual(lines('en'), ['warning (line 9): structured binding declaration set but not used']);
  assert.match(lines('ja')[0], /構造化束縛 \[a, b\] の名前を、どれもどこでも使っていません/);
});

test('ADR-035 例 5：auto [a, b](p);・auto [a, b]{p};・関数の外の構造化束縛の宣言は「まだ対応していません」', () => {
  const body = (decl) => sbProg(`    pair<int, int> p(1, 2);\n    ${decl}\n    cout << a << b;`, '#include <utility>');
  for (const decl of ['auto [a, b](p);', 'auto [a, b]{p};']) assert.ok(unsupportedOf(cppError(body(decl))), decl);
  assert.ok(unsupportedOf(cppError(sbProg('    cout << a << b;', '#include <utility>\npair<int, int> p(1, 2);\nauto [a, b] = p;'))));
});

// ADR-036：priority_queue・set の自分で書いた比べ方
const cmpEx1 = `#include <iostream>
#include <queue>
#include <set>
#include <string>
using namespace std;
int calls = 0;
struct Node {
    int d;
    int v;
    bool operator<(const Node &o) const {
        calls++;
        return d > o.d;
    }
};
struct ByLen {
    bool operator()(const string &a, const string &b) const {
        calls++;
        return a.size() < b.size();
    }
};
int main() {
    priority_queue<Node> pq;
    pq.push({5, 1});
    pq.push({2, 2});
    pq.push({7, 3});
    pq.push({1, 4});
    while (!pq.empty()) {
        cout << pq.top().d << ":" << pq.top().v << " ";
        pq.pop();
    }
    cout << calls << endl;
    calls = 0;
    set<string, ByLen> words;
    words.insert("kiwi");
    words.insert("apple");
    words.insert("fig");
    words.insert("pear");
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << calls << endl;
    return 0;
}
`;
const cmpNode = 'struct Node {\n    int d;\n    int v;\n};\n';

test('ADR-036 例 1：operator< を書いた構造体の priority_queue・比べ方の型の set が動き、比べ方を本物と同じ回数だけ呼ぶ', () => {
  assert.equal(cppOut(cmpEx1), '1:4 2:2 5:1 7:3 7\nfig kiwi apple 8\n');
});

test('ADR-036 例 2：push・insert の行から比べ方の関数に入る。set は比べ方の順に並び、型の欄は set<string, ByLen>', () => {
  const dbg = new CDebugger(cmpEx1, { lang: 'cpp' });
  const entered = [];
  let ev;
  for (let r = dbg.humanStep(); !r.done; r = dbg.humanStep()) {
    ev = dbg.getCurrentEvent();
    const top = ev.callStack.at(-1);
    if (ev.callStack.length === 2 && /operator/.test(top.name)) entered.push(`${top.name}@${top.loc?.line}`);
  }
  assert.ok(entered[0]?.startsWith('Node::operator<@24') || entered[0]?.startsWith('operator<@24'), JSON.stringify(entered.slice(0, 3)));
  assert.ok(entered.some(s => /ByLen::operator\(\)@35|operator\(\)@35/.test(s)), JSON.stringify(entered.filter(s => /\(\)/.test(s)).slice(0, 3)));
  const env = ev.frameEnvs.at(-1), types = ev.callStack.at(-1).varTypes;
  assert.deepEqual(vm.entries(env.words).map(([, x]) => vm.literal(x)), ['"fig"', '"kiwi"', '"apple"']);
  assert.equal(types.words, 'set<string, ByLen>');
});

test('ADR-036 例 3：比べ方の書き方の誤りは g++ と同じ文面で、使った行で止める', () => {
  const e = cppError(adapterMain(cmpNode.replace(/^/gm, '    ') + '    priority_queue<Node> pq;\n    pq.push({1, 2});'));
  assert.equal(e.gcc, "no match for 'operator<' (operand types are 'const Node' and 'const Node')");
  assert.equal(e.line, 14);   // push の行
  const cmp = (sig, body) => `#include <iostream>\n#include <queue>\n#include <set>\n#include <vector>\nusing namespace std;\n${cmpNode}struct Cmp {\n    bool operator()${sig} {\n        return true;\n    }\n};\nint main() {\n${body}\n    return 0;\n}\n`;
  assert.equal(cppError(cmp('(int a, int b)', '    set<int, Cmp> s;\n    s.insert(1);')).gcc, 'static assertion failed: comparison object must be invocable as const');
  assert.equal(cppError(cmp('(const Node &a, const Node &b) const', '    priority_queue<int, vector<int>, Cmp> pq;\n    pq.push(1);')).gcc, "no match for call to '(Cmp) (int&, int&)'");
});

test('ADR-036 例 4：フィールドのある比べ方の型・比べ方のオブジェクトを渡して作ることは「まだ対応していません」（ラムダ式の比べ方は ADR-037 で動くようにした）', () => {
  const fields = '#include <queue>\n#include <vector>\nusing namespace std;\nstruct Cmp {\n    int k = 1;\n    bool operator()(int a, int b) const {\n        return a * k > b * k;\n    }\n};\nint main() {\n    priority_queue<int, vector<int>, Cmp> pq;\n    pq.push(1);\n    return 0;\n}\n';
  assert.ok(unsupportedOf(cppError(fields)));
  const obj = '#include <set>\nusing namespace std;\nstruct Cmp {\n    bool operator()(int a, int b) const {\n        return a > b;\n    }\n};\nint main() {\n    set<int, Cmp> s(Cmp{});\n    s.insert(1);\n    return 0;\n}\n';
  assert.ok(unsupportedOf(cppError(obj)));
});

test('ADR-036：greater<構造体> のプログラムを同じプロセスで 2 回動かしても同じ（画面で実行し直すとき。比べ方の型を名前で使い回していた）', () => {
  const src = adapterMain('    struct Task {\n        int pri;\n        bool operator>(const Task &o) const { return pri > o.pri; }\n    };\n    priority_queue<Task, vector<Task>, greater<Task>> pq;\n    pq.push({3});\n    pq.push({1});\n    cout << pq.top().pri << endl;');
  assert.equal(cppOut(src), '1\n');
  assert.equal(cppOut(src), '1\n');
});

// ── ADR-037：ラムダ式の比べ方（decltype(cmp)） ──
const lambdaEx1 = `#include <iostream>
#include <queue>
#include <set>
#include <string>
#include <vector>
using namespace std;
int main() {
    vector<int> dist = {4, 1, 3};
    int calls = 0;
    auto cmp = [&](int a, int b) {
        calls++;
        return dist[a] > dist[b];
    };
    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);
    pq.push(0);
    pq.push(1);
    pq.push(2);
    while (!pq.empty()) {
        cout << pq.top() << " ";
        pq.pop();
    }
    cout << calls << endl;
    auto byLen = [](const string &a, const string &b) { return a.size() < b.size(); };
    set<string, decltype(byLen)> words(byLen);
    words.insert("kiwi");
    words.insert("apple");
    words.insert("fig");
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << endl;
    return 0;
}
`;
const lambdaMain = (body) => adapterMain(`    auto cmp = [](int a, int b) { return a > b; };\n${body}`);

test('ADR-037 例 1：decltype(cmp) の priority_queue（[&] で変数を参照する）・set が動き、比べ方を本物と同じ回数だけ呼ぶ', () => {
  assert.equal(cppOut(lambdaEx1), '1 2 0 3\nfig kiwi apple \n');
});

test('ADR-037 例 2：push・insert の行からラムダ式に入る。型の欄は priority_queue<int, vector<int>, decltype(cmp)>', () => {
  const dbg = new CDebugger(lambdaEx1, { lang: 'cpp' });
  const entered = new Set();
  let ev;
  for (let r = dbg.humanStep(); !r.done; r = dbg.humanStep()) {
    ev = dbg.getCurrentEvent();
    const top = ev.callStack.at(-1);
    if (ev.callStack.length === 2) entered.add(`${top.name}@${top.loc?.line}`);
  }
  assert.ok(entered.has('lambda#1@16') && entered.has('lambda#2@26'), JSON.stringify([...entered]));
  const types = ev.callStack.at(-1).varTypes;
  assert.equal(types.pq, 'priority_queue<int, vector<int>, decltype(cmp)>');
  assert.equal(types.words, 'set<string, decltype(byLen)>');
});

test('ADR-037 例 3：ラムダ式を渡さずに作る・引数の合わないラムダ式は、g++ と同じ文面で止める', () => {
  const pq = cppError(lambdaMain('    priority_queue<int, vector<int>, decltype(cmp)> pq;\n    pq.push(1);'));
  assert.equal(pq.gcc, "no matching function for call to 'std::priority_queue<int, std::vector<int>, main()::<lambda(int, int)> >::priority_queue()'");
  assert.equal(pq.line, 10);
  // set は g++ の最初の誤りがライブラリの中だけ（利用者のプログラムの行がない）なので、tests/cpp-compile-errors では比べられない。行は宣言の行
  const set = cppError(lambdaMain('    set<int, decltype(cmp)> s;\n    s.insert(1);'));
  assert.equal(set.gcc, "use of deleted function 'main()::<lambda(int, int)>::<lambda>()'");
  assert.equal(set.line, 10);
  const bad = adapterMain('    auto cmp = [](const string &a, const string &b) { return a < b; };\n    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);\n    pq.push(1);');
  assert.equal(cppError(bad).gcc, "no match for call to '(main()::<lambda(const std::string&, const std::string&)>) (int&, int&)'");
});

test('ADR-037 例 4：ラムダ式でない変数の decltype・(cmp) のほかの形で作ること・mutable のラムダ式は「まだ対応していません」', () => {
  assert.equal(unsupportedOf(cppError(adapterMain('    int x = 1;\n    priority_queue<int, vector<int>, decltype(x)> pq;'))), 'decltype is not supported yet');
  assert.ok(unsupportedOf(cppError(lambdaMain('    vector<int> v = {1, 2};\n    set<int, decltype(cmp)> s(v.begin(), v.end(), cmp);\n    s.insert(3);'))));
  assert.ok(unsupportedOf(cppError(adapterMain('    int n = 0;\n    auto cmp = [n](int a, int b) mutable { n++; return a < b; };\n    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);\n    pq.push(1);'))));
});

// ── ADR-038：vector・string・map・set のイテレーター（イテレーターを変数に入れて使う。使えなくなったイテレーターは未定義動作として止める） ──
const iterEx1 = `#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
#include <algorithm>
using namespace std;
int main() {
    vector<int> v = {3, 8, 5, 8};
    for (auto it = v.begin(); it != v.end(); ++it) {
        *it = *it * 10;
    }
    auto f = find(v.begin(), v.end(), 50);
    cout << (f - v.begin()) << " " << *max_element(v.begin(), v.end()) << endl;
    for (auto it = v.begin(); it != v.end();) {
        if (*it == 80) {
            it = v.erase(it);
        } else {
            ++it;
        }
    }
    cout << v.size() << endl;
    map<string, int> m = {{"b", 2}, {"a", 1}};
    auto mi = m.find("b");
    mi->second = 20;
    cout << mi->first << " " << m["b"] << endl;
    set<int> s = {7, 2, 9};
    auto si = s.lower_bound(5);
    cout << *si << " " << *s.begin() << endl;
    return 0;
}
`;
const iterMain = (body) => `#include <iostream>\n#include <vector>\n#include <string>\n#include <map>\n#include <set>\n#include <algorithm>\nusing namespace std;\nint main() {\n${body}\n    int end = 0;\n    return end;\n}\n`;

test('ADR-038 例 1：イテレーターで vector を回して書き換える・find・max_element・erase しながら回す・map の find・set の lower_bound（g++ と同じ出力）', () => {
  assert.equal(cppOut(iterEx1), '2 80\n2\nb 20\n7 2\n');
});

test('ADR-038 例 2：メモリのビューで、vector のイテレーターは指す要素へ矢印（→v[1]）、end() は矢印なしで v.end()。map・set のイテレーターも指す要素へ矢印', () => {
  const src = iterMain('    vector<int> v = {10, 20, 30};\n    auto it = v.begin() + 1;\n    auto e = v.end();\n    map<string, int> m = {{"a", 1}, {"b", 2}};\n    auto mi = m.find("b");\n    set<int> s = {4, 8};\n    auto si = s.begin();');
  const ev = new CDebugger(src, { lang: 'cpp' }).trace.filter(e => e.callStack.length === 1).at(-1);
  const f = ev.frameEnvs.at(-1);
  assert.equal(vm.literal(f.it), '→v[1]');
  assert.equal(vm.pointer(f.it).target, f.v);
  assert.equal(vm.pointer(f.it).key, 1);
  assert.equal(vm.literal(f.e), 'v.end()');
  assert.equal(vm.pointer(f.e), null);
  assert.equal(vm.literal(f.mi), '→m["b"]');
  assert.equal(vm.pointer(f.mi).target, f.m);
  assert.equal(vm.literal(f.si), '→s{4}');
  assert.equal(vm.pointer(f.si).target, f.s);
  assert.equal(ev.callStack[0].varTypes.it, 'vector<int>::iterator');
});

test('ADR-038 例 3：push_back で領域を取り直したあとの古いイテレーター・end() の要素を使うと、未定義動作として止める（英語は -D_GLIBCXX_DEBUG と同じ文面）', () => {
  const stale = cppError(iterMain('    vector<int> v = {1};\n    auto it = v.begin();\n    v.push_back(2);\n    cout << *it << endl;'));
  assert.equal(stale.cause.kind, 'dangling');
  assert.match(stale.message, /使えなくなったイテレーター/);
  assert.equal(stale.cause.english, 'attempt to dereference a singular iterator.');
  const end = cppError(iterMain('    set<int> s = {1};\n    cout << *s.find(5) << endl;'));
  assert.match(end.message, /end\(\) の位置のイテレーターが指す要素/);
  assert.equal(end.cause.english, 'attempt to dereference a past-the-end iterator.');
  // 領域を取り直さない push_back（reserve した後）のあとは、前のイテレーターをそのまま使える
  assert.equal(cppOut(iterMain('    vector<int> v;\n    v.reserve(4);\n    v.push_back(1);\n    auto it = v.begin();\n    v.push_back(2);\n    cout << *it << endl;')), '1\n');
});

test('ADR-038 例 4：逆向きのイテレーター（rbegin）・範囲の insert・比べ方を渡す max_element・copy_if、swap の前に取ったイテレーターを swap のあとに使うことは「まだ対応していません」', () => {
  assert.ok(unsupportedOf(cppError(iterMain('    vector<int> v = {1, 2};\n    auto it = v.rbegin();'))));
  assert.ok(unsupportedOf(cppError(iterMain('    vector<int> v = {1, 2};\n    vector<int> w = {3};\n    v.insert(v.end(), w.begin(), w.end());'))));
  assert.ok(unsupportedOf(cppError(iterMain('    vector<int> v = {1, 2};\n    auto it = max_element(v.begin(), v.end(), [](int a, int b) { return a > b; });'))));
  assert.ok(unsupportedOf(cppError(iterMain('    vector<int> v = {1, 2}, w(2);\n    auto it = copy_if(v.begin(), v.end(), w.begin(), [](int x) { return x > 1; });'))));   // find_if は ADR-045 で動くようにした
  // 本物では、swap の前に取ったイテレーターは相手のコンテナの要素へ移って使える。エンジンはまねず、誤りとも言わない
  const sw = cppError(iterMain('    vector<int> v = {1, 2, 3}, w = {9};\n    auto it = v.begin() + 2;\n    swap(v, w);\n    cout << *it << endl;'));
  assert.equal(sw.cause.kind, 'unsupported');
  assert.equal(sw.cause.english, 'using an iterator taken before swap is not supported yet');
  assert.equal(cppError(iterMain('    set<int> a = {1}, b = {2};\n    auto it = a.begin();\n    swap(a, b);\n    cout << *it << endl;')).cause.kind, 'unsupported');
  assert.equal(cppOut(iterMain('    set<int> a = {1}, b = {2};\n    swap(a, b);\n    auto it = a.begin();\n    cout << *it << endl;')), '2\n');
});

// ── ADR-039：自分のクラスを範囲 for で回す（begin()・end()。イテレーターはクラスの中のクラス・ポインタ・vector のイテレーター） ──
const rangeEx1 = `#include <iostream>
#include <vector>
#include <string>
using namespace std;
class Range {
    int lo, hi;
public:
    Range(int a, int b) : lo(a), hi(b) {}
    struct Iter {
        int cur;
        int operator*() const { return cur; }
        Iter &operator++() { ++cur; return *this; }
        bool operator!=(const Iter &o) const { return cur != o.cur; }
    };
    Iter begin() const { return Iter{lo}; }
    Iter end() const { return Iter{hi}; }
};
class Bag {
    int data[3] = {3, 1, 4};
public:
    using iterator = int *;
    iterator begin() { return data; }
    iterator end() { return data + 3; }
};
class Team {
    vector<string> names;
public:
    Team() {
        names.push_back("ann");
        names.push_back("bob");
    }
    auto begin() const { return names.begin(); }
    auto end() const { return names.end(); }
};
int main() {
    int sum = 0;
    for (int x : Range(1, 4)) {
        sum += x;
    }
    Bag b;
    for (int &x : b) {
        x *= 10;
    }
    Range::Iter it = Range(5, 9).begin();
    ++it;
    cout << sum << " " << *b.begin() << " " << *it << endl;
    for (const string &s : Team()) {
        cout << s << " ";
    }
    cout << endl;
    return 0;
}
`;

test('ADR-039 例 1：クラスの中のイテレーターのクラス・ポインタ（using iterator = int *）・auto で vector のイテレーターを返す begin()・end() のクラスを、範囲 for で回せる（g++ と同じ出力）', () => {
  assert.equal(cppOut(rangeEx1), '6 30 6\nann bob \n');
  // クラスの中のイテレーターのクラスは、外のクラスの private のメンバーを使える（g++ と同じ）
  const box = `#include <iostream>
using namespace std;
class Box {
    int data[3] = {7, 8, 9};
public:
    struct Iter {
        const Box *box;
        int i;
        int operator*() const { return box->data[i]; }
        Iter &operator++() { ++i; return *this; }
        bool operator!=(const Iter &o) const { return i != o.i; }
    };
    Iter begin() const { return Iter{this, 0}; }
    Iter end() const { return Iter{this, 3}; }
};
int main() {
    Box b;
    for (int x : b) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
`;
  assert.equal(cppOut(box), '7 8 9 \n');
});

test('ADR-039 例 2：範囲 for の begin()・end()・operator!=・operator*・operator++ は、自分で書いた関数として呼ばれ、呼び出しが見える。隠れた変数（__begin など）は変数に出ない', () => {
  const src = `struct Range {
    struct Iter {
        int cur;
        int operator*() const { return cur; }
        Iter &operator++() { ++cur; return *this; }
        bool operator!=(const Iter &o) const { return cur != o.cur; }
    };
    Iter begin() const { return Iter{1}; }
    Iter end() const { return Iter{3}; }
};
int main() {
    Range r;
    int sum = 0;
    for (int x : r) {
        sum += x;
    }
    return sum;
}
`;
  const trace = new CDebugger(src, { lang: 'cpp' }).trace;
  const calls = [];
  for (const e of trace) {
    const top = e.callStack.at(-1);
    if (e.callStack.length === 2 && calls.at(-1)?.id !== top.callId) calls.push({ id: top.callId, name: top.name });
  }
  assert.deepEqual(calls.map(c => c.name), ['Range::begin', 'Range::end', 'Range::Iter::operator!=', 'Range::Iter::operator*',
    'Range::Iter::operator++', 'Range::Iter::operator!=', 'Range::Iter::operator*', 'Range::Iter::operator++', 'Range::Iter::operator!=']);
  const names = new Set(trace.filter(e => e.callStack.length === 1).flatMap(e => Object.keys(e.frameEnvs.at(-1) ?? {})));
  assert.deepEqual([...names].sort(), ['r', 'sum', 'x']);
  // for の行の式の評価に、コンパイラが作る式（__begin != __end・++__begin・*__begin）は出ない
  const forLine = new Set(trace.filter(e => e.callStack.length === 1 && e.loc?.line === 14).map(e => e.nodeType));
  assert.deepEqual([...forLine].sort(), ['BlockStatement', 'ForOfStatement', 'Identifier', 'LoopBinding', 'RangeCheck']);
  // クラスの中のクラスの型の名前は Range::Iter（g++・gdb と同じ）
  assert.equal(new CDebugger(src.replace('    return sum;', '    Range::Iter i = r.begin();\n    return sum;'), { lang: 'cpp' }).trace.filter(e => e.callStack.length === 1).at(-1).callStack[0].varTypes.i, 'Range::Iter');
});

test('ADR-039 例 3：イテレーターのクラスの演算子が足りない・値を返す operator* を参照で受け取る・決まる前の auto の戻り値は、g++ と同じ文面で止める', () => {
  const iter = (ops, loop) => `struct Iter {\n    int cur;\n${ops}\n};\nstruct Range {\n    Iter begin() const { return Iter{0}; }\n    Iter end() const { return Iter{2}; }\n};\nint main() {\n    Range r;\n${loop}\n    return 0;\n}\n`;
  const deref = '    int operator*() const { return cur; }', inc = '    Iter &operator++() { ++cur; return *this; }', ne = '    bool operator!=(const Iter &o) const { return cur != o.cur; }';
  assert.equal(cppError(iter([deref, ne].join('\n'), '    for (int x : r) {}')).gcc, "no match for 'operator++' (operand type is 'Iter')");
  assert.equal(cppError(iter([inc, ne].join('\n'), '    for (int x : r) {}')).gcc, "no match for 'operator*' (operand type is 'Iter')");
  assert.equal(cppError(iter([deref, inc].join('\n'), '    for (int x : r) {}')).gcc, "no match for 'operator!=' (operand types are 'Iter' and 'Iter')");
  assert.equal(cppError(iter([deref, inc, ne].join('\n'), '    for (int &x : r) {}')).gcc, "cannot bind non-const lvalue reference of type 'int&' to an rvalue of type 'int'");
  assert.equal(cppError('auto f();\nint main() {\n    return f();\n}\nauto f() {\n    return 1;\n}\n').gcc, "use of 'auto f()' before deduction of 'auto'");
});

test('ADR-039 例 4：ふつうの関数の begin(r)・end(r)、デストラクタを書いたイテレーターのクラス、クラスの中の enum は「まだ対応していません」', () => {
  const bag = 'struct Bag {\n    int d[2] = {1, 2};\n};\n';
  assert.equal(unsupportedOf(cppError(`${bag}int *begin(Bag &b) { return b.d; }\nint *end(Bag &b) { return b.d + 2; }\nint main() {\n    Bag b;\n    for (int x : b) {}\n    return 0;\n}\n`)), 'range-based for with non-member begin and end is not supported yet');
  assert.ok(unsupportedOf(cppError('struct I {\n    int c;\n    ~I() {}\n    int operator*() { return c; }\n    I &operator++() { ++c; return *this; }\n    bool operator!=(const I &o) const { return c != o.c; }\n};\nstruct R {\n    I begin() { return I{0}; }\n    I end() { return I{1}; }\n};\nint main() {\n    R r;\n    for (int x : r) {}\n    return 0;\n}\n')));
  assert.equal(unsupportedOf(cppError('struct A {\n    enum Color { RED, GREEN };\n};\nint main() {\n    return 0;\n}\n')), 'enums inside a class are not supported yet');
});

// ── ADR-040：unordered_map・unordered_set（並び・バケツの数が libstdc++ と同じ） ──
const hashEx1 = `#include <iostream>
#include <string>
#include <unordered_map>
#include <unordered_set>
using namespace std;
int main() {
    unordered_map<string, int> count;
    string words[] = {"apple", "banana", "apple", "cherry", "banana", "apple"};
    for (const string &w : words) {
        count[w]++;
    }
    for (const auto &[w, n] : count) {
        cout << w << " " << n << endl;
    }
    unordered_set<int> seen;
    int xs[] = {5, 3, 18, 5, 1, 31, 3};
    for (int x : xs) {
        seen.insert(x);
    }
    for (int x : seen) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
`;

test('ADR-040 例 1：unordered_map・unordered_set を範囲 for で回す順が、g++ と同じ（小さい順でも入れた順でもない）', () => {
  assert.equal(cppOut(hashEx1), 'cherry 1\nbanana 2\napple 3\n1 3 31 18 5 \n');
});

test('ADR-040 例 2：バケツの数は 1 → 13 → 29 と本物と同じに増え、reserve で増やせる。s = { … } は reserve した数を残す', () => {
  const src = `#include <iostream>
#include <unordered_set>
using namespace std;
int main() {
    unordered_set<int> s;
    cout << s.bucket_count() << " ";
    s.insert(1);
    cout << s.bucket_count() << " ";
    for (int i = 2; i <= 14; i++) {
        s.insert(i);
    }
    cout << s.bucket_count() << " ";
    s.reserve(100);
    cout << s.bucket_count() << " ";
    s = {5, 3};
    cout << s.bucket_count() << " " << s.size() << endl;
    return 0;
}
`;
  assert.equal(cppOut(src), '1 13 29 103 103 2\n');
});

test('ADR-040 例 3：変数のビューの型は unordered_map<string, int>、値は本物の並びの順。バケツが増えたあとに前のイテレーターを使うと、理由を説明して止める', () => {
  const trace = new CDebugger(hashEx1, { lang: 'cpp' }).trace;
  const last = trace.filter(e => e.callStack.length === 1).at(-1);
  assert.equal(last.callStack[0].varTypes.count, 'unordered_map<string, int>');
  assert.equal(last.callStack[0].varTypes.seen, 'unordered_set<int>');
  const e = cppError('#include <unordered_set>\nusing namespace std;\nint main() {\n    unordered_set<int> s = {1, 2, 3};\n    auto it = s.find(2);\n    for (int i = 10; i < 30; i++) {\n        s.insert(i);\n    }\n    return *it;\n}\n');
  assert.match(e.message, /再ハッシュ/);
  assert.equal(e.cause?.loc?.line ?? e.line, 9);
});

test('ADR-040 例 4：並んでいないので lower_bound はない・イテレーターは -- で戻れない・pair には std::hash がない、を g++ と同じ文面で止める', () => {
  const H = '#include <unordered_map>\n#include <unordered_set>\n#include <string>\n#include <utility>\nusing namespace std;\n';
  assert.equal(cppError(`${H}int main() {\n    unordered_map<string, int> m;\n    m.lower_bound("a");\n    return 0;\n}\n`).gcc,
    "'class std::unordered_map<std::__cxx11::basic_string<char>, int>' has no member named 'lower_bound'");
  assert.equal(cppError(`${H}int main() {\n    unordered_set<int> s;\n    auto it = s.end();\n    --it;\n    return 0;\n}\n`).gcc,
    "no match for 'operator--' (operand type is 'std::__detail::_Node_iterator<int, true, false>')");
  assert.match(cppError(`${H}int main() {\n    unordered_set<pair<int, int>> s;\n    return 0;\n}\n`).gcc, /^use of deleted function 'std::unordered_set<_Value, _Hash, _Pred, _Alloc>::unordered_set\(\)/);
});

// ── ADR-041：size_t・<stdint.h> の型など、標準のヘッダーが定める型の名前 ──
const sizeEx1 = `#include <stdio.h>
#include <string.h>
int main(void) {
    const char *s = "banana";
    size_t n = 0;
    for (size_t i = 0; i < strlen(s); i++) {
        if (s[i] == 'a') {
            n++;
        }
    }
    printf("%zu %zu\\n", n, sizeof(n) - 3);
    return 0;
}
`;

test('ADR-041 例 1：C の size_t の変数と for 文が gcc と同じに動き、変数のビューの型は unsigned long', () => {
  assert.equal(stdout(sizeEx1), '3 5\n');
  const trace = new CDebugger(sizeEx1).trace;
  const last = trace.filter(e => e.callStack.length === 1).at(-1);
  assert.equal(last.callStack[0].varTypes.n, 'unsigned long');
});

test('ADR-041 例 2：C++ の int64_t・uint8_t・size_t・string::npos が g++ と同じに動く', () => {
  assert.equal(cppOut(`#include <iostream>
#include <string>
#include <cstdint>
using namespace std;
int main() {
    int64_t big = INT64_MAX;
    uint8_t b = 200;
    b += 100;
    string s = "kiwi";
    size_t pos = s.find('z');
    cout << big << " " << static_cast<int>(b) << " " << (pos == string::npos) << endl;
    return 0;
}
`), '9223372036854775807 44 1\n');
});

test('ADR-041 例 3：ヘッダーが足りないときは、本物と同じ文面で止め、含めるヘッダーを説明する', () => {
  const e = syntaxError('#include <math.h>\nint main(void) {\n    size_t n = 1;\n    return (int)n;\n}\n');
  assert.equal(e.gcc, "unknown type name 'size_t'");
  assert.match(e.message, /<stddef\.h> を #include します/);
  assert.equal(cppError('#include <iostream>\nint main() {\n    std::int32_t x = 1;\n    return x;\n}\n').gcc, "'int32_t' is not a member of 'std'");
});

// ── ADR-042：multiset（同じ値の並び・イテレーターが本物と同じ） ──
const msEx1 = `#include <iostream>
#include <set>
#include <iterator>
using namespace std;
int main() {
    multiset<int> scores = {70, 85, 70, 92, 85, 70};
    scores.insert(85);
    cout << scores.size() << " " << scores.count(70) << " " << scores.count(85) << endl;
    auto it = scores.find(85);
    auto jt = scores.insert(70);
    cout << *it << " " << distance(scores.begin(), it) << " " << distance(scores.begin(), jt) << endl;
    cout << *jt << " ";
    scores.erase(it);
    cout << scores.count(85) << endl;
    size_t removed = scores.erase(70);
    cout << removed << " " << scores.size() << endl;
    for (int x : scores) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
`;

test('ADR-042 例 1：multiset は同じ値も並べ、erase(it) は 1 つだけ、erase(x) はすべて消す（g++ と同じ）', () => {
  assert.equal(cppOut(msEx1), '7 3 3\n85 4 3\n70 2\n4 3\n85 85 92 \n');
});

test('ADR-042 例 2：変数のビューの型は multiset<int>。erase(it) で消した要素のイテレーターを使うと止め、同じ値のほかの要素のイテレーターは使える', () => {
  const trace = new CDebugger(msEx1, { lang: 'cpp' }).trace;
  const last = trace.filter(e => e.callStack.length === 1).at(-1);
  assert.equal(last.callStack[0].varTypes.scores, 'multiset<int>');
  const e = cppError('#include <set>\n#include <iterator>\nusing namespace std;\nint main() {\n    multiset<int> s = {2, 2, 2};\n    auto it = s.begin();\n    auto jt = next(it);\n    s.erase(it);\n    int a = *jt;\n    return *it + a;\n}\n');
  assert.equal(e.cause?.loc?.line ?? e.line, 10);
  assert.match(e.message, /erase で消した/);
});

test('ADR-042 例 3：operator< の構造体の multiset は、比べ方で同じ要素を入れた順に並べる（g++ と同じ）', () => {
  const src = `#include <iostream>
#include <set>
#include <string>
using namespace std;
struct Job {
    int prio;
    string name;
    bool operator<(const Job &o) const { return prio < o.prio; }
};
int main() {
    multiset<Job> jobs;
    jobs.insert({2, "write"});
    jobs.insert({1, "read"});
    jobs.insert({2, "test"});
    jobs.insert({1, "plan"});
    for (const Job &j : jobs) cout << j.prio << j.name << " ";
    cout << endl;
    return 0;
}
`;
  assert.equal(cppOut(src), '1read 1plan 2write 2test \n');
});

// ── ADR-043：deque（先頭にも後ろにも足せる。足しても参照は同じ要素を指す） ──
const dqEx1 = `#include <iostream>
#include <deque>
using namespace std;
int main() {
    deque<int> d = {10, 20};
    int &last = d.back();
    int *p = &d[0];
    d.push_front(5);
    d.push_back(30);
    last += 1;
    *p += 1;
    for (int x : d) cout << x << " ";
    cout << endl;
    d.pop_front();
    cout << d.front() << " " << d.size() << endl;
    return 0;
}
`;

test('ADR-043 例 1：deque は先頭にも後ろにも足せ、足す前に取った参照・ポインタは同じ要素を指したまま（g++ と同じ）', () => {
  assert.equal(cppOut(dqEx1), '5 11 21 30 \n11 3\n');
});

test('ADR-043 例 2：変数のビューの型は deque<int>。push_front のあと、ポインタ p の矢印は同じ要素（いまは 1 番のマス）を指す', () => {
  const dbg = new CDebugger(dqEx1, { lang: 'cpp' });
  const env = (line) => dbg.trace.find(e => e.loc?.line === line && e.callStack.length === 1).frameEnvs.at(-1);   // その行を実行する前
  const before = env(8), after = env(10);
  assert.equal(dbg.trace.findLast(e => e.callStack.length === 1).callStack[0].varTypes.d, 'deque<int>');
  assert.deepEqual(vm.pointer(before.p), { target: before.d, key: 0 });
  assert.deepEqual(vm.pointer(after.p), { target: after.d, key: 1 });
  assert.equal(vm.literal(after.p), '&d[1]');
});

test('ADR-043 例 3：要素を足したあとの前のイテレーター・pop_front で消した要素を指す参照は止め、vector の push_front は g++ と同じ誤り', () => {
  const e1 = cppError('#include <deque>\nusing namespace std;\nint main() {\n    deque<int> d = {1};\n    auto it = d.begin();\n    d.push_back(2);\n    return *it;\n}\n');
  assert.equal(e1.cause?.loc?.line ?? e1.line, 7);
  assert.match(e1.message, /使えなくなったイテレーター.*push_back/);
  const e2 = cppError('#include <deque>\nusing namespace std;\nint main() {\n    deque<int> d = {1, 2};\n    int &r = d.front();\n    d.pop_front();\n    return r;\n}\n');
  assert.equal(e2.cause?.loc?.line ?? e2.line, 7);
  assert.match(e2.message, /deque の範囲の外/);
  const e3 = cppError('#include <vector>\nusing namespace std;\nint main() {\n    vector<int> v;\n    v.push_front(1);\n    return 0;\n}\n');
  assert.match(e3.message, /vector には push_front というメソッドはありません/);
});

// ── ADR-044：map の pair のキー・operator< を書いた構造体のキー ──
const mkEx1 = `#include <iostream>
#include <map>
using namespace std;
struct Cell {
    int r;
    int c;
    bool operator<(const Cell &o) const {
        if (r != o.r) return r < o.r;
        return c < o.c;
    }
};
int main() {
    map<Cell, int> cost;
    cost[{1, 1}] = 5;
    cost[{0, 2}] = 3;
    cost[{1, 0}] = 4;
    cost[{1, 1}] += 10;
    map<pair<int, int>, string> name;
    name[{2, 3}] = "b";
    name[make_pair(1, 9)] = "a";
    for (auto &[k, v] : cost) cout << k.r << k.c << "=" << v << " ";
    cout << endl;
    for (auto &[k, v] : name) cout << k.first << k.second << v << " ";
    cout << cost.count({0, 2}) << endl;
    return 0;
}
`;

test('ADR-044 例 1：pair のキー・operator< を書いた構造体のキーの map は、キーの小さい順に並ぶ（g++ と同じ）', () => {
  assert.equal(cppOut(mkEx1), '02=3 10=4 11=15 \n19a 23b 1\n');
});

test('ADR-044 例 2：cost[{1, 0}] = 4; の行からは Cell::operator< に 6 回入る（本物の std::map と同じ回数。空の map に足す 1 行目では入らない）。型の欄は map<Cell, int>', () => {
  const dbg = new CDebugger(mkEx1, { lang: 'cpp' });
  const calls = {};
  const seen = new Set();
  for (const e of dbg.trace) {
    const f = e.callStack[1];
    if (e.callStack.length === 2 && f.name === 'Cell::operator<' && !seen.has(f.callId)) { seen.add(f.callId); calls[f.loc.line] = (calls[f.loc.line] ?? 0) + 1; }
  }
  assert.deepEqual(calls, { 15: 3, 16: 6, 17: 3, 24: 3 });
  const types = dbg.trace.findLast(e => e.callStack.length === 1).callStack[0].varTypes;
  assert.equal(types.cost, 'map<Cell, int>');
  assert.equal(types.name, 'map<pair<int, int>, string>');
});

test('ADR-044 例 3：operator< のない構造体のキー・キーにできない { } は g++ と同じ誤り、比べ方の型を書いた map は「まだ」', () => {
  const e1 = cppError('#include <map>\nusing namespace std;\nstruct P {\n    int x;\n};\nint main() {\n    map<P, int> m;\n    m[{1}] = 2;\n    return 0;\n}\n');
  assert.equal(e1.line, 8);
  assert.equal(e1.gcc, "no match for 'operator<' (operand types are 'const P' and 'const P')");
  const e2 = cppError('#include <map>\nusing namespace std;\nint main() {\n    map<pair<int, int>, int> m;\n    m[{1, 2, 3}] = 4;\n    return 0;\n}\n');
  assert.equal(e2.gcc, "no match for 'operator[]' (operand types are 'std::map<std::pair<int, int>, int>' and '<brace-enclosed initializer list>')");
  const e3 = cppError('#include <map>\n#include <functional>\nusing namespace std;\nint main() {\n    map<int, int, greater<int>> m;\n    return 0;\n}\n');
  assert.match(e3.message, /map の 3 つ目の型引数（比べ方の型） はまだ対応していません/);
});

// ── ADR-045：関数を渡すアルゴリズム（find_if・count_if・remove_if など）と <numeric> ──
const algEx1 = `#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> score = {72, 45, 90, 38, 61};
    int pass = count_if(score.begin(), score.end(), [](int s) { return s >= 60; });
    score.erase(remove_if(score.begin(), score.end(), [](int s) { return s < 40; }), score.end());
    cout << pass << " " << score.size() << " " << accumulate(score.begin(), score.end(), 0) << endl;
    vector<double> price = {1.5, 2.5};
    cout << accumulate(price.begin(), price.end(), 0) << " " << accumulate(price.begin(), price.end(), 0.0) << endl;
    vector<string> names = {"ann", "", "bob"};
    auto e = remove_if(names.begin(), names.end(), [](const string &t) { return t.empty(); });
    for (auto &t : names) cout << "[" << t << "]";
    cout << " " << (e - names.begin()) << endl;
    return 0;
}
`;

test('ADR-045 例 1：count_if・remove_if（erase と組で）・accumulate は g++ と同じ結果。小数の範囲を 0 から足すと int に切り捨てる。remove_if で動かした元の string は空になる', () => {
  assert.equal(cppOut(algEx1), '3 4 268\n3 4\n[ann][bob][] 2\n');
});

test('ADR-045 例 2：ステップ実行で、渡したラムダ式に要素ごとに入る（count_if・remove_if は 5 回、文字列の remove_if は 3 回。本物と同じ回数）', () => {
  const dbg = new CDebugger(algEx1, { lang: 'cpp' });
  const calls = {};
  const seen = new Set();
  for (const e of dbg.trace) {
    const f = e.callStack[1];
    if (e.callStack.length === 2 && f.lambda && !seen.has(f.callId)) { seen.add(f.callId); calls[f.loc.line] = (calls[f.loc.line] ?? 0) + 1; }
  }
  assert.deepEqual(calls, { 9: 5, 10: 5, 15: 3 });
});

test('ADR-045 例 3：ラムダ式の引数の型が要素と合わない・accumulate の最初の値を "" にして string を足すと g++ と同じ誤り。::toupper は「まだ」', () => {
  const e1 = cppError('#include <vector>\n#include <string>\n#include <algorithm>\nusing namespace std;\nint main() {\n    vector<int> v = {1, 2};\n    auto it = find_if(v.begin(), v.end(), [](string s) { return s.empty(); });\n    return 0;\n}\n');
  assert.equal(e1.line, 7);
  assert.equal(e1.gcc, "no match for call to '(main()::<lambda(std::string)>) (int&)'");
  const e2 = cppError('#include <vector>\n#include <string>\n#include <numeric>\nusing namespace std;\nint main() {\n    vector<string> v = {"a", "b"};\n    string s = accumulate(v.begin(), v.end(), "");\n    return 0;\n}\n');
  assert.equal(e2.gcc, "cannot convert 'std::__cxx11::basic_string<char>' to 'const char*' in assignment");
  assert.match(e2.message, /string\(""\) と書きます/);
  const e3 = cppError('#include <string>\n#include <algorithm>\n#include <cctype>\nusing namespace std;\nint main() {\n    string s = "ab";\n    transform(s.begin(), s.end(), s.begin(), ::toupper);\n    return 0;\n}\n');
  assert.match(e3.message, /名前の前の ::.*はまだ対応していません/);
});

test('ADR-045 例 4（追記）：sort の比べ方に、引数の数が合わない関数・void を返す関数を渡すと、英語の表示は g++ と同じ文面（関数へのポインタの型は「int, int」と空白 1 つ）', () => {
  const sortWith = (decl) => `#include <algorithm>\n#include <vector>\n${decl}\nint main() {\n    std::vector<int> v = {2, 1};\n    std::sort(v.begin(), v.end(), cmp);\n    return v[0];\n}\n`;
  assert.equal(cppError(sortWith('bool cmp(int a) { return a > 0; }')).gcc, 'too many arguments to function');
  assert.equal(cppError(sortWith('bool cmp(int a, int b, int c) { return a > b + c; }')).gcc, 'too few arguments to function');
  assert.equal(cppError(sortWith('void cmp(int a, int b) { }')).gcc, 'void value not ignored as it ought to be');
  const e = cppError('int f(int a, int b) { return a; }\nint main() {\n    int (*p)(int, int) = f;\n    double *x = p;\n    return 0;\n}\n');
  assert.equal(e.gcc, "cannot convert 'int (*)(int, int)' to 'double*' in initialization");
});

test('ADR-044 例 4（追記）：operator< の中で値を入れていないメンバーを読むと、説明の名前は、set に入れようとした変数（b.y）か、map の中の要素（m[0].first.y）', () => {
  const key = 'struct K { int x; int y; bool operator<(const K &o) const { return y < o.y; } };';
  const s = cppError(`#include <set>\n${key}\nint main() {\n    std::set<K> s;\n    K a;\n    a.x = 1;\n    s.insert(a);\n    K b;\n    b.x = 2;\n    s.insert(b);\n    return 0;\n}\n`);
  assert.equal(s.cause.english, "use of uninitialized value 'b.y'");
  assert.match(s.message, /値を入れていない変数 b\.y を読みました/);
  const m = cppError(`#include <map>\n${key}\nint main() {\n    std::map<K, int> m;\n    K a;\n    a.x = 1;\n    m[a] = 1;\n    K b;\n    b.x = 2;\n    m[b] = 2;\n    return 0;\n}\n`);
  assert.equal(m.cause.english, "use of uninitialized value 'm[0].first.y'");
  const w = cppError(`#include <set>\n${key}\nstruct W { K k; };\nint main() {\n    std::set<K> s;\n    K a;\n    a.x = 1;\n    a.y = 1;\n    s.insert(a);\n    W w;\n    w.k.x = 2;\n    s.count(w.k);\n    return 0;\n}\n`);
  assert.equal(w.cause.english, "use of uninitialized value 'w.k.y'");
});

// ── ADR-046：スマートポインタ（unique_ptr・shared_ptr・weak_ptr）と std::move ──
const smartEx1 = `#include <iostream>
#include <memory>
#include <string>
using namespace std;
struct Item {
    int id;
    Item(int i) : id(i) {}
    ~Item() { cout << "free " << id << endl; }
};
int main() {
    auto a = make_unique<Item>(1);
    auto b = move(a);
    cout << (a == nullptr) << " " << b->id << endl;
    shared_ptr<Item> s = make_shared<Item>(2);
    {
        shared_ptr<Item> t = s;
        cout << s.use_count() << endl;
    }
    cout << s.use_count() << endl;
    string x = "abc";
    string y = move(x);
    cout << y << " " << x.size() << endl;
    return 0;
}
`;

test('ADR-046 例 1：unique_ptr を move で移し、shared_ptr の持ち主の数はブロックを出ると戻る。string の move は元を空にする。解放の順も g++ と同じ', () => {
  assert.equal(cppOut(smartEx1), '1 1\n2\n1\nabc 0\nfree 2\nfree 1\n');
});

test('ADR-046 例 2：メモリのビューの HEAP の箱の見出しは make_shared Item (use_count 2)・make_unique Item。s と t は同じ箱を指す。終わりに解放し忘れを知らせない', () => {
  const dbg = new CDebugger(smartEx1, { lang: 'cpp' });
  const ev = dbg.trace.find(e => e.loc?.line === 17 && e.callStack.length === 1 && e.frameEnvs.at(-1)?.t !== undefined);
  const env = ev.frameEnvs.at(-1);
  const outer = ev.frameEnvs.at(-2) ?? env;
  const s = env.s ?? outer.s, t = env.t, b = env.b ?? outer.b;
  assert.equal(vm.label(vm.pointer(s).target), 'make_shared Item (use_count 2)');
  assert.equal(vm.pointer(t).target.__c.id, vm.pointer(s).target.__c.id);
  assert.equal(vm.label(vm.pointer(b).target), 'make_unique Item');
  assert.deepEqual(runC(smartEx1, { lang: 'cpp' }).leaks, []);
});

test('ADR-046 例 3：unique_ptr を写す・ポインタを = で入れると g++ と同じ誤り。move(p) と書くよう説明する', () => {
  const e1 = cppError('#include <memory>\nusing namespace std;\nint main() {\n    unique_ptr<int> p = make_unique<int>(1);\n    unique_ptr<int> q = p;\n    return *q;\n}\n');
  assert.equal(e1.line, 5);
  assert.equal(e1.gcc, "use of deleted function 'std::unique_ptr<_Tp, _Dp>::unique_ptr(const std::unique_ptr<_Tp, _Dp>&) [with _Tp = int; _Dp = std::default_delete<int>]'");
  assert.match(e1.message, /move\(p\) と書きます/);
  const e2 = cppError('#include <memory>\nusing namespace std;\nint main() {\n    unique_ptr<int> p = new int(3);\n    return *p;\n}\n');
  assert.equal(e2.gcc, "conversion from 'int*' to non-scalar type 'std::unique_ptr<int>' requested");
});

test('ADR-046 例 4：互いを指す shared_ptr は解放されず、weak_ptr にすると解放される', () => {
  const src = (back) => `#include <iostream>\n#include <memory>\nusing namespace std;\nstruct P {\n    shared_ptr<P> next;\n    ${back}<P> back;\n};\nint main() {\n    auto a = make_shared<P>();\n    auto b = make_shared<P>();\n    a->next = b;\n    b->back = a;\n    return 0;\n}\n`;
  const leaks = runC(src('shared_ptr'), { lang: 'cpp' }).leaks;
  assert.equal(leaks.length, 2);
  assert.match(leakNotice(leaks, 'ja'), /解放されなかった領域が 2 つあります.*片方を weak_ptr にします/);
  assert.deepEqual(runC(src('weak_ptr'), { lang: 'cpp' }).leaks, []);
});

test('ADR-046 例 5：unique_ptr が解放したあとの get() の値を読むと止まる。map の値・配列の unique_ptr は「まだ」', () => {
  const e1 = cppError('#include <iostream>\n#include <memory>\nusing namespace std;\nint main() {\n    int *r;\n    {\n        auto p = make_unique<int>(4);\n        r = p.get();\n    }\n    cout << *r << endl;\n    return 0;\n}\n');
  assert.equal(e1.cause.kind, 'use-after-free');
  assert.match(e1.message, /unique_ptr が解放した領域を読もうとしました/);
  const e2 = cppError('#include <memory>\n#include <map>\nusing namespace std;\nint main() {\n    map<int, unique_ptr<int>> m;\n    return 0;\n}\n');
  assert.match(e2.message, /まだ対応していません/);
  const e3 = cppError('#include <memory>\nusing namespace std;\nint main() {\n    unique_ptr<int[]> a(new int[3]);\n    return 0;\n}\n');
  assert.match(e3.message, /まだ対応していません/);
});

// ── ADR-047：デストラクタを書いたクラスの vector・deque ─────────────────────────
const dtorItem = (ctor0 = false) => `#include <iostream>\n#include <vector>\n#include <map>\nusing namespace std;\nstruct Item {\n    int id;\n${ctor0 ? '    Item() : id(0) { cout << "make 0" << endl; }\n' : ''}    Item(int i) : id(i) { cout << "make " << id << endl; }\n    ~Item() { cout << "free " << id << endl; }\n};\n`;

test('ADR-047 例 1：取り直しで古い要素を、pop_back で最後の要素を、main の終わりに残りを壊す（g++ と同じ順）', () => {
  const src = `${dtorItem()}int main() {\n    vector<Item> v;\n    v.push_back(Item(1));\n    v.push_back(Item(2));\n    cout << "pop" << endl;\n    v.pop_back();\n    cout << "end" << endl;\n    return 0;\n}\n`;
  assert.equal(cppOut(src), 'make 1\nfree 1\nmake 2\nfree 1\nfree 2\npop\nfree 2\nend\nfree 1\n');
});

test('ADR-047 例 2：vector<Item> v(2) と v.resize(3) は、要素ごとに引数のないコンストラクタを呼ぶ', () => {
  const src = `${dtorItem(true)}int main() {\n    vector<Item> v(2);\n    v.resize(3);\n    cout << "end" << endl;\n    return 0;\n}\n`;
  assert.equal(cppOut(src), 'make 0\nmake 0\nmake 0\nfree 0\nfree 0\nend\nfree 0\nfree 0\nfree 0\n');
});

test('ADR-047 例 3：for (Item x : v) は、回ごとに x を壊す（break で抜けるときも）', () => {
  const src = `${dtorItem()}int main() {\n    vector<Item> v;\n    v.reserve(2);\n    v.emplace_back(1);\n    v.emplace_back(2);\n    for (Item x : v) {\n        cout << "x " << x.id << endl;\n    }\n    for (Item x : v) {\n        cout << "y " << x.id << endl;\n        break;\n    }\n    cout << "end" << endl;\n    return 0;\n}\n`;
  assert.equal(cppOut(src), 'make 1\nmake 2\nx 1\nfree 1\nx 2\nfree 2\ny 1\nfree 1\nend\nfree 1\nfree 2\n');
});

test('ADR-047 例 4：デストラクタを書いたクラスを map の値にするのは「まだ対応していません」', () => {
  const e = cppError(`${dtorItem(true)}int main() {\n    map<int, Item> m;\n    m[1].id = 5;\n    return 0;\n}\n`);
  assert.match(unsupportedOf(e), /std::map of 'Item' that needs a destructor call/);
  assert.match(e.message, /デストラクタを呼ぶ値（Item）を map に入れること/);
});

// ── ADR-048：スレッド（段階 1） ─────────────────────────
const thr = (body) => `#include <iostream>\n#include <thread>\n#include <mutex>\n#include <atomic>\n#include <vector>\n#include <chrono>\n#include <algorithm>\nusing namespace std;\n${body}`;

test('ADR-048 例 1：thread は止まる所でだけ動き、流れの見出しは main・thread 1 (a)・thread 2 (b)', () => {
  const src = thr('void w(int k) { cout << k << endl; }\nint main() {\n    thread a(w, 1);\n    thread b(w, 2);\n    a.join();\n    b.join();\n    return 0;\n}\n');
  const r = runC(src, { lang: 'cpp' });
  assert.equal(Buffer.from(r.stdout).toString(), '1\n2\n');
  assert.deepEqual(r.trace[r.trace.length - 1].flows.map(f => f.name), ['main', 'thread 1 (a)', 'thread 2 (b)']);
});

test('ADR-048 例 2：守らずに count++ するとデータ競合で止まる。mutex か atomic で守ると 2000', () => {
  const body = (decl, inc) => thr(`${decl}\nvoid add() { for (int i = 0; i < 1000; i++) ${inc} }\nint main() {\n    thread a(add), b(add);\n    a.join();\n    b.join();\n    cout << count << endl;\n    return 0;\n}\n`);
  const e = cppError(body('int count = 0;', 'count++;'));
  assert.equal(e.cause.kind, 'data-race');
  assert.equal(e.cause.loc.line, 10);
  assert.match(e.message, /データ競合/);
  assert.equal(cppOut(body('int count = 0;\nmutex m;', '{ lock_guard<mutex> g(m); count++; }')), '2000\n');
  assert.equal(cppOut(body('atomic<int> count(0);', 'count++;')), '2000\n');
});

test('ADR-048 例 3：join も detach もしない thread は、main の終わりで terminate', () => {
  const e = cppError(thr('void w() {}\nint main() {\n    thread t(w);\n    return 0;\n}\n'));
  assert.equal(e.cause.kind, 'terminate');
  assert.match(e.message, /join も detach もしないまま、変数 t の寿命が終わりました/);
});

test('ADR-048 例 4：detach したスレッドは、main が終わると途中で止まり、コンソールに注意が出る', () => {
  const src = thr('void w() {\n    this_thread::sleep_for(chrono::milliseconds(100));\n    cout << "late" << endl;\n}\nint main() {\n    thread t(w);\n    t.detach();\n    cout << "main" << endl;\n    return 0;\n}\n');
  const r = runC(src, { lang: 'cpp', noticeLang: 'ja' });
  assert.equal(Buffer.from(r.stdout).toString(), 'main\n');
  assert.ok(r.consoleLogs.some(l => l.text.includes('detach したスレッド thread 1 (t) は、main が終わったので途中で止まりました')));
});

test('ADR-048 例 5：sort の比べ方の中で mutex を待つのは「まだスレッドを止められません」、for_each の中は動く', () => {
  const body = (call) => thr(`mutex m;\nint s = 0;\nint main() {\n    vector<int> v = {3, 1, 2};\n    thread t([] { lock_guard<mutex> g(m); this_thread::sleep_for(chrono::milliseconds(20)); });\n    this_thread::sleep_for(chrono::milliseconds(5));\n    ${call}\n    t.join();\n    cout << s << endl;\n    return 0;\n}\n`);
  const e = cppError(body('sort(v.begin(), v.end(), [](int a, int b) { lock_guard<mutex> g(m); return a < b; });'));
  assert.equal(e.unsupported, true, e.message);
  assert.match(e.message, /比べ方の関数の中では、まだスレッドを止められません/);
  assert.equal(cppOut(body('for_each(v.begin(), v.end(), [](int x) { lock_guard<mutex> g(m); s += x; });')), '6\n');
});

// ── ADR-048 の追記：スレッドの段階 2 ─────────────────────────
const thr2 = (body) => `#include <iostream>\n#include <thread>\n#include <mutex>\n#include <condition_variable>\n#include <future>\n#include <queue>\n#include <stdexcept>\nusing namespace std;\n${body}`;

test('ADR-048 段階 2 例 1：消費者は cv.wait で止まり「cv を待っている」、notify されると鍵を取り直すまで「mutex m を待っている」', () => {
  const src = thr2('mutex m;\ncondition_variable cv;\nqueue<int> q;\nvoid consumer() {\n    unique_lock<mutex> lk(m);\n    cv.wait(lk, [] { return !q.empty(); });\n    cout << "got " << q.front() << endl;\n}\nint main() {\n    thread c(consumer);\n    this_thread::sleep_for(chrono::milliseconds(5));\n    {\n        lock_guard<mutex> g(m);\n        q.push(7);\n        cv.notify_one();\n        this_thread::sleep_for(chrono::milliseconds(5));\n    }\n    c.join();\n    return 0;\n}\n');
  const r = runC(src, { lang: 'cpp' });
  assert.equal(Buffer.from(r.stdout).toString(), 'got 7\n');
  const waits = r.trace.map(ev => ev.flows?.[1]?.wait).filter(Boolean);
  assert.ok(waits.includes('notify cv'), waits.join(' / '));
  assert.ok(waits.includes('lock m (held by main)'), waits.join(' / '));
  assert.ok(waits.indexOf('notify cv') < waits.indexOf('lock m (held by main)'));
});

test('ADR-048 段階 2 例 2：auto f = async(sum, 1, 100); で thread 1 (f) ができ、f.get() で結果を受け取る。タスクの中の例外は get で投げ直される', () => {
  const src = thr2('int sum(int a, int b) {\n    if (a > b) throw runtime_error("empty");\n    int s = 0;\n    for (int i = a; i <= b; i++) s += i;\n    return s;\n}\nint main() {\n    auto f = async(sum, 1, 100);\n    cout << f.get() << endl;\n    auto g = async(sum, 2, 1);\n    try {\n        g.get();\n    } catch (const runtime_error &e) {\n        cout << e.what() << endl;\n    }\n    return 0;\n}\n');
  const r = runC(src, { lang: 'cpp' });
  assert.equal(Buffer.from(r.stdout).toString(), '5050\nempty\n');
  assert.deepEqual(r.trace.at(-1).flows.map(x => x.name), ['main', 'thread 1 (f)', 'thread 2 (g)']);
});

test('ADR-048 段階 2 例 3：promise<int> p; の future を別のスレッドが待ち、p.set_value(42) で get が返る', () => {
  const src = thr2('int main() {\n    promise<int> p;\n    auto f = p.get_future();\n    thread t([&f] { cout << f.get() << endl; });\n    p.set_value(42);\n    t.join();\n    return 0;\n}\n');
  assert.equal(cppOut(src), '42\n');
});

test('ADR-048 段階 2 例 4：2 つの mutex を逆の順に取る 2 つのスレッドも、scoped_lock ならデッドロックしない', () => {
  const body = (lk1, lk2) => thr2(`mutex a, b;\nint n = 0;\nvoid f1() { for (int i = 0; i < 3; i++) { ${lk1} this_thread::sleep_for(chrono::milliseconds(1)); n++; } }\nvoid f2() { for (int i = 0; i < 3; i++) { ${lk2} this_thread::sleep_for(chrono::milliseconds(1)); n++; } }\nint main() {\n    thread t1(f1), t2(f2);\n    t1.join();\n    t2.join();\n    cout << n << endl;\n    return 0;\n}\n`);
  assert.equal(cppOut(body('scoped_lock lk(a, b);', 'scoped_lock lk(b, a);')), '6\n');
  const e = cppError(body('lock_guard<mutex> x(a); this_thread::sleep_for(chrono::milliseconds(1)); lock_guard<mutex> y(b);', 'lock_guard<mutex> x(b); this_thread::sleep_for(chrono::milliseconds(1)); lock_guard<mutex> y(a);'));
  assert.equal(e.cause.kind, 'deadlock');
});

// ── ADR-048 の追記：スレッドの段階 3（C の pthread） ─────────────────────────
const thr3 = (body) => `#include <stdio.h>\n#include <stdint.h>\n#include <stdbool.h>\n#include <pthread.h>\n${body}`;
const cRun = (src) => runC(src, { lang: 'c' });
const cErr = (src) => { try { cRun(src); } catch (e) { return e.cause ?? e; } assert.fail('エラーにならなかった'); };

test('ADR-048 段階 3 例 1：pthread_create(&a, …) で thread 1 (a) ができ、pthread_join(a, &ret) で main が止まり、ret にスレッドが返した値が入る', () => {
  const src = thr3('void *square(void *arg) {\n    int n = (int)(intptr_t)arg;\n    return (void *)(intptr_t)(n * n);\n}\nint main(void) {\n    pthread_t a;\n    void *ret;\n    pthread_create(&a, NULL, square, (void *)(intptr_t)7);\n    pthread_join(a, &ret);\n    printf("%d\\n", (int)(intptr_t)ret);\n    return 0;\n}\n');
  const r = cRun(src);
  assert.equal(Buffer.from(r.stdout).toString(), '49\n');
  assert.deepEqual(r.trace.at(-1).flows.map(x => x.name), ['main', 'thread 1 (a)']);
  assert.ok(r.trace.some(ev => ev.flows?.[0]?.wait === 'join thread 1 (a)'));
});

test('ADR-048 段階 3 例 2：pthread_mutex_lock で守った count++ は 2 つのスレッドでも 200 になり、mutex を外すとデータ競合として止まる', () => {
  const body = (inc) => thr3(`int count = 0;\npthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;\nvoid *work(void *arg) {\n    for (int i = 0; i < 100; i++) {\n        ${inc}\n    }\n    return arg;\n}\nint main(void) {\n    pthread_t a, b;\n    pthread_create(&a, NULL, work, NULL);\n    pthread_create(&b, NULL, work, NULL);\n    pthread_join(a, NULL);\n    pthread_join(b, NULL);\n    printf("%d\\n", count);\n    return 0;\n}\n`);
  assert.equal(Buffer.from(cRun(body('pthread_mutex_lock(&m); count++; pthread_mutex_unlock(&m);')).stdout).toString(), '200\n');
  const e = cErr(body('count++;'));
  assert.equal(e.kind, 'data-race');
  assert.match(e.message, /count を同期なしで使いました/);
});

test('ADR-048 段階 3 例 3：ループの変数のアドレス &i をスレッドに渡す誤りは、未定義動作として止まる', () => {
  const src = thr3('void *show(void *arg) {\n    int id = *(int *)arg;\n    printf("%d\\n", id);\n    return NULL;\n}\nint main(void) {\n    pthread_t ts[3];\n    for (int i = 0; i < 3; i++) pthread_create(&ts[i], NULL, show, &i);\n    for (int i = 0; i < 3; i++) pthread_join(ts[i], NULL);\n    return 0;\n}\n');
  const e = cErr(src);
  assert.equal(e.kind, 'dangling');
  assert.equal(e.loc.line, 6);
  assert.match(e.message, /なくなった変数 i を、ポインタを通して読もうとしました/);
});

test('ADR-048 段階 3 例 4：while (!ready) pthread_cond_wait(&cv, &m); で止まり「cv の pthread_cond_signal を待っている」、pthread_cond_signal(&cv) で起きる', () => {
  const src = thr3('#include <unistd.h>\nbool ready = false;\npthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;\npthread_cond_t cv = PTHREAD_COND_INITIALIZER;\nvoid *waiter(void *arg) {\n    pthread_mutex_lock(&m);\n    while (!ready) pthread_cond_wait(&cv, &m);\n    pthread_mutex_unlock(&m);\n    printf("go\\n");\n    return arg;\n}\nint main(void) {\n    pthread_t t;\n    pthread_create(&t, NULL, waiter, NULL);\n    sleep(0);\n    pthread_mutex_lock(&m);\n    ready = true;\n    pthread_cond_signal(&cv);\n    pthread_mutex_unlock(&m);\n    pthread_join(t, NULL);\n    return 0;\n}\n');
  const r = cRun(src);
  assert.equal(Buffer.from(r.stdout).toString(), 'go\n');
  const waits = r.trace.map(ev => ev.flows?.[1]?.wait).filter(Boolean);
  assert.ok(waits.includes('signal cv'), waits.join(' / '));
});

// ── ADR-049：ラベルと goto ──
const gotoStops = (src) => {
  const dbg = new CDebugger(src);
  const out = [];
  while (!dbg.humanStep().done) out.push(dbg.getCurrentEvent().loc.line);
  return out;
};
const gotoErr = (src, lang = 'c') => { try { runC(src, { lang }); } catch (e) { return e; } assert.fail('止まらなかった'); };

test('ADR-049 例 1：入れ子のループの中の goto found; のステップ実行は、if の次に found: の後の文で止まる', () => {
  const src = '#include <stdio.h>\nint main(void) {\n    int a[2][2] = {{1, 2}, {3, 4}};\n    for (int i = 0; i < 2; i++) {\n        for (int j = 0; j < 2; j++) {\n            if (a[i][j] == 3) goto found;\n        }\n    }\n    printf("none\\n");\n    return 1;\nfound:\n    printf("found\\n");\n    return 0;\n}\n';
  assert.equal(stdout(src), 'found\n');
  const stops = gotoStops(src);
  const k = stops.lastIndexOf(6);
  assert.equal(stops[k + 1], 12, stops.join(' '));
  assert.ok(!stops.includes(9), stops.join(' '));
});

test('ADR-049 例 2：if (!p) goto fail; … fail: free(q); で、free(q) の行へ飛ぶ（片付けてから 1 を返す）', () => {
  const src = '#include <stdio.h>\n#include <stdlib.h>\nint main(void) {\n    int *q = malloc(sizeof(int));\n    int *p = NULL;\n    if (!p) goto fail;\n    printf("ok\\n");\n    free(q);\n    return 0;\nfail:\n    free(q);\n    printf("fail\\n");\n    return 1;\n}\n';
  const r = runC(src);
  assert.equal(Buffer.from(r.stdout).toString(), 'fail\n');
  assert.equal(r.exitCode, 1);
  assert.equal(r.leaks.length, 0);
});

test("ADR-049 例 3：C++ の goto skip; int x = 5; skip: … は g++ と同じ jump to label 'skip' で止まる（C は通る）", () => {
  const body = '    int n = 1;\n    if (n > 0) goto skip;\n    int x = 5;\n    n = x;\nskip:\n    printf("%d\\n", n);\n    return 0;\n';
  const e = gotoErr(`#include <stdio.h>\nint main() {\n${body}}\n`, 'cpp');
  assert.equal(e.gcc, "jump to label 'skip'");
  assert.equal(e.line, 7);
  assert.equal(stdout(`#include <stdio.h>\nint main(void) {\n${body}}\n`), '1\n');
});

test("ADR-049 例 4：goto nowhere; は gcc と同じ label 'nowhere' used but not defined で止まる", () => {
  const e = gotoErr('int main(void) {\n    goto nowhere;\n    return 0;\n}\n');
  assert.equal(e.gcc, "label 'nowhere' used but not defined");
  assert.equal(e.line, 2);
});

// ── ADR-050：vector が領域を取り直したあとの、古いイテレーター・ポインタ・参照 ──
/** 名前 name の変数の、メモリのビューの文字と矢印の先の変化（同じものが続く間は 1 つ。値を入れる前の ? は除く） */
const shownOver = (src, name) => {
  const out = [];
  for (const ev of new CDebugger(src, { lang: 'cpp' }).trace) {
    const x = ev.frameEnvs?.at(-1)?.[name];
    if (x === undefined || vm.literal(x) === '?') continue;
    const p = vm.pointer(x);
    const s = `${vm.kind(x) === 'number' ? 'value' : vm.literal(x)} ${p ? `arrow ${p.key}` : 'none'}`;
    if (out.at(-1) !== s) out.push(s);
  }
  return out;
};

test('ADR-050 例 1：push_back で領域を取り直すと、イテレーターは →v[0] と矢印から (invalid) で矢印なしに変わり、取り直すと矢印に戻る（前の時点の図は変わらない）', () => {
  const src = iterMain('    vector<int> v = {1, 2, 3};\n    auto it = v.begin();\n    v.push_back(4);\n    it = v.begin();\n    cout << *it << endl;');
  assert.deepEqual(shownOver(src, 'it'), ['→v[0] arrow 0', '(invalid) none', '→v[0] arrow 0']);
  // 配列のビューの添字の印も同じ
  const marks = new CDebugger(src, { lang: 'cpp' }).trace.map(ev => ev.frameEnvs?.at(-1)?.it).filter(x => x && vm.literal(x) === '(invalid)');
  assert.ok(marks.length > 0);
  assert.ok(marks.every(x => vm.arrayView(x) === null));
  // 取り直さずに要素が動いたとき（erase より後ろの位置）も同じ
  assert.deepEqual(shownOver(iterMain('    vector<int> v = {1, 2, 3};\n    auto it = v.begin() + 1;\n    v.erase(v.begin());\n    int done = 1;'), 'it'), ['→v[1] arrow 1', '(invalid) none']);
  // map・set の消した要素・再ハッシュも同じ書き方。swap の前に取ったもの（本物では使える）は (invalid) と書かない
  assert.deepEqual(shownOver(iterMain('    set<int> s = {4, 8};\n    auto it = s.begin();\n    s.erase(4);\n    int done = 1;'), 'it'), ['→s{4} arrow 0', '(invalid) none']);
  assert.deepEqual(shownOver('#include <unordered_set>\nusing namespace std;\nint main() {\n    unordered_set<int> s = {4};\n    s.reserve(20);\n    auto it = s.begin();\n    s.reserve(100);\n    int done = 1;\n    return 0;\n}\n', 'it'), ['→s{4} arrow 0', '(invalid) none']);
  assert.deepEqual(shownOver(iterMain('    vector<int> v = {1}, w = {2};\n    auto it = v.begin();\n    swap(v, w);\n    int done = 1;'), 'it'), ['→v[0] arrow 0', 'v.? none']);
  assert.deepEqual(shownOver(iterMain('    set<int> v = {1}, w = {2};\n    auto it = v.begin();\n    swap(v, w);\n    int done = 1;'), 'it'), ['→v{1} arrow 0', 'v.? none']);
});

test('ADR-050 例 2：要素への参照・ポインタも、領域を取り直すと (invalid) で矢印なしになり、使うと止まる', () => {
  const body = '    vector<int> v = {1, 2, 3};\n    int &r = v[0];\n    int *p = &v[1];\n    v.push_back(4);\n';
  assert.deepEqual(shownOver(iterMain(`${body}    int done = 1;`), 'p'), ['&v[1] arrow 1', '(invalid) none']);
  assert.deepEqual(shownOver(iterMain(`${body}    int done = 1;`), 'r'), ['value arrow 0', '(invalid) none']);
  assert.deepEqual(shownOver(iterMain('    vector<int> v = {1}, w = {2};\n    int *p = &v[0];\n    swap(v, w);\n    int done = 1;'), 'p'), ['&v[0] arrow 0', '&v.? none']);
  for (const [use, verb, en] of [['cout << r << endl;', '読もう', 'READ'], ['r = 99;', '書き換えよう', 'WRITE'], ['cout << *p << endl;', '読もう', 'READ']]) {
    const e = cppError(iterMain(`${body}    ${use}`));
    assert.equal(e.cause.kind, 'use-after-free', use);
    assert.match(e.message, new RegExp(`使えなくなったポインタ・参照で、vector の要素を${verb}としました`), use);
    assert.equal(e.cause.english, `heap-use-after-free: ${en} of freed memory`, use);
  }
});

test('ADR-050 例 3：reserve で足りていれば、push_back のあとも参照・ポインタ・イテレーターの矢印は残り、そのまま使える', () => {
  const src = iterMain('    vector<int> v = {1, 2, 3};\n    v.reserve(10);\n    int &r = v[0];\n    int *p = &v[1];\n    auto it = v.begin() + 2;\n    v.push_back(4);\n    cout << r << *p << *it << endl;');
  assert.equal(cppOut(src), '123\n');
  assert.deepEqual(shownOver(src, 'r'), ['value arrow 0']);
  assert.deepEqual(shownOver(src, 'p'), ['&v[1] arrow 1']);
  assert.deepEqual(shownOver(src, 'it'), ['→v[2] arrow 2']);
});

test('ADR-050 例 4：代入の右辺の中で push_back しても、左辺の memo[n]・v[0].x・クラスの代入は止まらない（C++17 は右辺が先）', () => {
  const top = '#include <iostream>\n#include <vector>\nusing namespace std;\n';
  assert.equal(cppOut(`${top}vector<int> memo;\nint f(int n) {\n    while ((int)memo.size() <= n) memo.push_back(0);\n    if (n < 2) return n;\n    memo[n] = f(n - 1) + f(n - 2);\n    return memo[n];\n}\nint g() { memo.push_back(1); memo.reserve(memo.capacity() + 1); return 7; }\nint main() {\n    cout << f(9) << endl;\n    memo[0] += g();\n    cout << memo[0] << endl;\n    return 0;\n}\n`), '34\n7\n');
  assert.equal(cppOut(`${top}struct Q {\n    int x;\n    Q(int a) : x(a) {}\n    Q &operator=(const Q &o) { x = o.x; return *this; }\n};\nvector<Q> v;\nint k() { v.push_back(Q(2)); return 8; }\nQ q() { v.push_back(Q(3)); v.push_back(Q(4)); return Q(9); }\nint main() {\n    v.push_back(Q(1));\n    v[0].x = k();\n    cout << v[0].x << endl;\n    v[0] = q();\n    cout << v[0].x << endl;\n    return 0;\n}\n`), '8\n9\n');
  // 参照を通す左辺は、右辺のあとも古い領域を指す
  assert.equal(cppError(`${top}vector<int> v = {1};\nint g() { v.push_back(2); return 7; }\nint main() {\n    int &r = v[0];\n    r = g();\n    return 0;\n}\n`).cause.kind, 'use-after-free');
});

// ── ADR-051：assert（台帳 XR-075） ──

test('ADR-051 例 1：成り立つ assert は何もしない', () => {
  assert.equal(stdout('#include <assert.h>\n#include <stdio.h>\n\nint main(void) {\n    int n = 3;\n    assert(n > 0);\n    printf("%d\\n", n);\n    return 0;\n}\n'), '3\n');
});

test('ADR-051 例 2：成り立たない assert は、その行で止まり、条件を見せる。それまでの出力は残る', () => {
  const e = runError('#include <assert.h>\n#include <stdio.h>\n\nint half(int n) {\n    assert(n % 2 == 0);\n    return n / 2;\n}\n\nint main(void) {\n    printf("%d\\n", half(4));\n    printf("%d\\n", half(3));\n    return 0;\n}\n');
  assert.equal(e.cause.kind, 'assert');
  assert.equal(e.cause.loc.line, 5);
  assert.match(e.message, /assert の条件 n % 2 == 0 が成り立ちませんでした（関数 half。/);
  assert.equal(e.cause.english, "Assertion `n % 2 == 0' failed.");
  assert.equal(Buffer.from(e.stdout).toString(), '2\n');
});

test('ADR-051 例 3：#define NDEBUG を #include <assert.h> の前に書くと、成り立たない assert でも止まらない（条件も評価しない）', () => {
  assert.equal(stdout('#include <stdio.h>\n#define NDEBUG\n#include <assert.h>\n\nint main(void) {\n    int n = 0;\n    assert(n++ > 5);\n    printf("%d\\n", n);\n    return 0;\n}\n'), '0\n');
});

// ── ADR-052：<iomanip>・<sstream>（台帳 XR-075） ──

const ioProg = (body) => `#include <iostream>\n#include <iomanip>\n#include <sstream>\n#include <string>\nusing namespace std;\n\nint main() {\n${body}\n    return 0;\n}\n`;
const ssShown = (src) => {
  const out = [];
  for (const ev of new CDebugger(src, { lang: 'cpp' }).trace) {
    const x = ev.frameEnvs?.at(-1)?.ss;
    if (x === undefined) continue;
    const s = vm.literal(x);
    if (out.at(-1) !== s) out.push(s);
  }
  return out;
};

test('ADR-052 例 1：setw の幅は、次に書く 1 つの値だけに効く', () => {
  assert.equal(cppOut(ioProg('    cout << setw(5) << 42 << 42 << endl;')), '   4242\n');
});

test('ADR-052 例 2：fixed・setprecision は、そのあとの値にも効き続ける', () => {
  assert.equal(cppOut(ioProg('    cout << fixed << setprecision(2) << 3.14159 << " " << 2.0 << endl;')), '3.14 2.00\n');
});

test('ADR-052 例 3：stringstream の中身は、文字列と読む位置（▸）で見える', () => {
  assert.deepEqual(ssShown(ioProg('    stringstream ss("12 34 56");\n    int a;\n    ss >> a;\n    cout << a << endl;')), ['"▸12 34 56"', '"12▸ 34 56"']);
});

test('ADR-052 例 4：最後まで読むと (eof, fail) と見え、while (ss >> x) が終わる', () => {
  const src = ioProg('    stringstream ss("12 34 56");\n    int x;\n    int sum = 0;\n    while (ss >> x) {\n        sum += x;\n    }\n    cout << sum << endl;');
  assert.equal(cppOut(src), '102\n');
  assert.deepEqual(ssShown(src), ['"▸12 34 56"', '"12▸ 34 56"', '"12 34▸ 56"', '"12 34 56▸" (eof)', '"12 34 56▸" (eof, fail)']);
});

test('ADR-052 例 5：stringstream は写せない（g++ と同じエラー）', () => {
  const e = cppError(ioProg('    stringstream a;\n    stringstream b = a;'));
  assert.match(e.message, /stringstream は写せません/);
  assert.match(e.gcc ?? e.english, /^use of deleted function 'std::__cxx11::basic_stringstream<_CharT, _Traits, _Alloc>::basic_stringstream\(const std::__cxx11::basic_stringstream<_CharT, _Traits, _Alloc>&\)/);
});

// ── ADR-053：まだ対応していない名前と構文を、書き間違いのように知らせない（台帳 XR-074）。全体は unsupported-names.test.js ──

const both = (e) => [e?.message, e?.gcc ?? e?.english];

test('ADR-053 例 1：本物の標準ライブラリにある型は「C にはありますが、まだ対応していません」。つづりの誤りは今までどおり', () => {
  const later = both(runError('#include <time.h>\nint main(void) {\n    clock_t t = 0;\n    return (int)t;\n}\n'));
  assert.match(later[0], /clock_t は C にはありますが、このツールはまだ対応していません/);
  assert.equal(later[1], "'clock_t' exists in C, but it is not supported yet");
  const typo = both(runError('int main(void) {\n    itn x = 1;\n    return x;\n}\n'));
  assert.match(typo[0], /型 itn が見つかりません$/);
  assert.equal(typo[1], "unknown type name 'itn'");
});

test('ADR-053 例 2：for に展開するマクロは、; の忘れでなく、マクロの使い方が未対応だと知らせる', () => {
  const [ja, en] = both(runError('#include <stdio.h>\n#define LOOP(i, n) for (int i = 0; i < (n); i++)\nint main(void) {\n    LOOP(k, 3) {\n        printf("%d\\n", k);\n    }\n    return 0;\n}\n'));
  assert.match(ja, /4行目.*マクロ LOOP を文・宣言・型に展開する使い方.*はまだ対応していません/);
  assert.equal(en, "the macro 'LOOP', which expands to statements, declarations or types, is not supported yet");
});

test('ADR-053 例 3：enum class は、型が見つからないのでなく、まだ対応していないと知らせる', () => {
  const [ja, en] = both(cppError('enum class Color { Red, Blue };\nint main() {\n    Color c = Color::Red;\n    return c == Color::Blue;\n}\n'));
  assert.match(ja, /1行目.*範囲付きの列挙型（enum class） はまだ対応していません/);
  assert.equal(en, 'enum class definitions are not supported yet');
});

test('ADR-053 例 4：つづりの誤り（vectr<int>）を「まだ対応していません」と言わない', () => {
  const [ja, en] = both(cppError('#include <vector>\nusing namespace std;\nint main() {\n    vectr<int> v;\n    return 0;\n}\n'));
  assert.match(ja, /テンプレート vectr が見つかりません（つづりを確かめてください）/);
  assert.equal(en, "'vectr' was not declared in this scope");
});

test('ADR-053 例 5：知らないヘッダーは、つづりの注意と「まだ対応していないだけかもしれません」の両方', () => {
  const [ja, en] = both(cppError('#include <iostrem>\nint main() {\n    return 0;\n}\n'));
  assert.match(ja, /ヘッダー <iostrem> が見つかりません（つづりを確かめてください。まだ対応していないだけかもしれません）/);
  assert.equal(en, 'iostrem: No such file or directory (<iostrem>: check the spelling; it may also just not be supported yet)');
});

test('ADR-053 例 6：using の別名と constexpr の定数（配列の大きさ）は動く', () => {
  assert.equal(cppOut('#include <iostream>\nusing Int = int;\nconstexpr Int N = 3;\nint main() {\n    Int a[N] = {1, 2, 3};\n    std::cout << a[2] << std::endl;\n    return 0;\n}\n'), '3\n');
});

// ── ADR-054：本物では動くのに違う答えになる・止まる書き方を直す（台帳 XR-083・XR-085 の C・C++ の分）。題材は tests/cases/40〜42・tests/cpp-cases/75〜78 ──

test('ADR-054 例 1：C++ の「条件 ? 文字 : 文字」は文字のまま表示される（数にならない）', () => {
  assert.equal(cppOut('#include <iostream>\nint main() {\n    bool b = true;\n    std::cout << (b ? \'a\' : \'b\') << std::endl;\n    for (int i = 1; i <= 4; i++) {\n        std::cout << i << ((i % 2 == 0) ? \'\\n\' : \' \');\n    }\n    return 0;\n}\n'), 'a\n1 2\n3 4\n');
});

test('ADR-054 例 2：C の pow は、底が 1 なら指数が無限大でも 1（NaN にならない）', () => {
  assert.equal(stdout('#include <stdio.h>\n#include <math.h>\nint main(void) {\n    double c = 0;\n    printf("%f\\n", pow(1.0, 1.0 / c));\n    printf("%f\\n", pow(-1.0, 1.0 / c));\n    return 0;\n}\n'), '1.000000\n1.000000\n');
});

test('ADR-054 例 3：C の ~変数、#define TRUE 1、const char *const *n、D(D(1)) は動く', () => {
  assert.equal(stdout('#include <stdio.h>\n#define TRUE 1\n#define D(x) (x + 1)\nint first(const char *const *n) {\n    return n[0][0];\n}\nint main(void) {\n    int a = 5;\n    int r = ~a;\n    const char *const names[] = {"xy"};\n    if (TRUE) {\n        printf("%d %d %d\\n", r, first(names), D(D(1)));\n    }\n    return 0;\n}\n'), '-6 120 3\n');
});

test('ADR-054 例 4：C++ の vector<std::string> v {"a", "b", "c"}・入れ子の vector・p<std::string>(s) は動く', () => {
  assert.equal(cppOut('#include <iostream>\n#include <string>\n#include <vector>\ntemplate <typename T>\nvoid p(T x) {\n    std::cout << x << std::endl;\n}\nint main() {\n    std::vector<std::string> v {"a", "b", "c"};\n    std::vector<std::vector<double>> c{ {1.0, 2.0, 3.0}, {4.0} };\n    std::string s = "hi";\n    std::cout << v[1] << c[0][2] << c[1].size() << std::endl;\n    p<std::string>(s);\n    return 0;\n}\n'), 'b31\nhi\n');
});

test('ADR-054 例 5：C++ の参照の引数の既定値（std::ostream& o = std::cout）、テンプレートの operator<<、public と private の同じ名前の関数、string += 数は動く', () => {
  assert.equal(cppOut('#include <iostream>\n#include <string>\n#include <vector>\nvoid put(int x, std::ostream& o = std::cout) {\n    o << x << std::endl;\n}\ntemplate <typename T>\nstd::ostream &operator<<(std::ostream &os, const std::vector<T> &v) {\n    for (int i = 0; i < (int)v.size(); i++) {\n        os << v[i] << " ";\n    }\n    return os;\n}\nclass N {\npublic:\n    void s(int a) { s(a, 2); }\nprivate:\n    void s(int a, int b) { std::cout << a + b << std::endl; }\n};\nint main() {\n    std::vector<int> v = {1, 2, 3};\n    std::string k;\n    char c = \'b\';\n    N n;\n    put(1);\n    std::cout << v << std::endl;\n    n.s(1);\n    k += c + \'A\' - \'a\';\n    std::cout << k << std::endl;\n    return 0;\n}\n'), '1\n1 2 3 \n3\nB\n');
  // private の方を外から呼ぶのは、今までどおり誤り（g++ と同じ文面）
  const [, en] = both(cppError('class N {\npublic:\n    void s(int a) { }\nprivate:\n    void s(int a, int b) { }\n};\nint main() {\n    N n;\n    n.s(1, 2);\n    return 0;\n}\n'));
  assert.equal(en, "'void N::s(int, int)' is private within this context");
});

test('ADR-054 例 6：C++ の関数の中の using namespace std; はそのブロックの中で効き、外では効かない', () => {
  assert.equal(cppOut('#include <iostream>\n#include <string>\nint main() {\n    using namespace std;\n    string s = "hi";\n    cout << s << endl;\n    return 0;\n}\n'), 'hi\n');
  const [, en] = both(cppError('#include <iostream>\nvoid first() {\n    using namespace std;\n    cout << 1 << endl;\n}\nint main() {\n    first();\n    cout << 2 << endl;\n    return 0;\n}\n'));
  assert.equal(en, "'cout' was not declared in this scope");
});

test('ADR-054 例 7：C++ の名前のない引数、プロトタイプの既定値、enum の名前の型、T(2)、std:: のない distance は動く', () => {
  assert.equal(cppOut('#include <iostream>\n#include <vector>\n#include <iterator>\nenum Color { RED, WHITE };\nint size(const std::vector<int>&);\nint twice(int x, int k = 2);\nint pick(int, int b) { return b; }\ntemplate <typename T>\nT half(T x) {\n    return x / T(2);\n}\nint main() {\n    std::vector<int> v = {4, 5, 6};\n    Color c = WHITE;\n    std::cout << pick(1, 2) << size(v) << twice(4) << c << half(3.0) << distance(v.begin(), v.end()) << std::endl;\n    return 0;\n}\nint size(const std::vector<int>& v) { return v.size(); }\nint twice(int x, int k) { return x * k; }\n'), '23811.53\n');
  // 引数が std の型でなければ、std:: のない max は今までどおり誤り（g++ と同じ）
  const [, en] = both(cppError('#include <iostream>\n#include <algorithm>\nint main() {\n    int a = 1;\n    int b = 2;\n    std::cout << max(a, b) << std::endl;\n    return 0;\n}\n'));
  assert.equal(en, "'max' was not declared in this scope");
});

test('ADR-054 例 8：内側の波かっこを省いた初期化（struct R r[] = { 1, "M", 2, "D" }）と、asin などの数学関数は動く', () => {
  assert.equal(stdout('#include <stdio.h>\n#include <math.h>\nstruct R { int n; const char *s; };\nint main(void) {\n    struct R r[] = { 1, "M", 2, "D" };\n    int m[2][2] = {1, 2, 3, 4};\n    printf("%zu %d%s %d %.4f\\n", sizeof r / sizeof r[0], r[1].n, r[1].s, m[1][0], asin(1.0));\n    return 0;\n}\n'), '2 2D 3 1.5708\n');
});

test('ADR-054 例 9：gcc・g++ では動くがまだ扱えない書き方は、書き間違いでなく「まだ対応していません」と知らせる（日本語と英語）', () => {
  const cases = [
    [runError, '#include <stdio.h>\nint main(void) {\n    int add(int a, int b) { return a + b; }\n    printf("%d\\n", add(1, 2));\n    return 0;\n}\n', /3行目.*関数の中で関数を定義すること.*はまだ対応していません/, 'defining a function inside a function (a gcc extension) is not supported yet'],
    [runError, '#include <stdio.h>\n#ifdef _MSC_VER\ntypedef unsigned __int64 u64;\n#else\ntypedef unsigned long long u64;\n#endif\nint main(void) {\n    u64 x = 5;\n    return (int)x;\n}\n', /2行目.*前処理の指令（#ifdef） はまだ対応していません/, 'the preprocessing directive #ifdef is not supported yet'],
    [runError, '#include <stdio.h>\n#include <string.h>\nint main(void) {\n    printf("%d\\n", strcasecmp("Ab", "aB"));\n    return 0;\n}\n', /strcasecmp は C にはありますが、このツールはまだ対応していません/, "'strcasecmp' exists in C, but it is not supported yet"],
    [runError, '#include <stdio.h>\nint main(void) {\n    printf("%d\\n", __builtin_popcountll(7ULL));\n    return 0;\n}\n', /gcc の組み込みの関数（__builtin_popcountll） はまだ対応していません/, "the gcc built-in function '__builtin_popcountll' is not supported yet"],
    [cppError, '#include <stdexcept>\nint main() {\n    try {\n        throw new std::runtime_error("U");\n    } catch (std::runtime_error *e) {\n        delete e;\n    }\n    return 0;\n}\n', /4行目.*new で標準の例外（std::runtime_error）を作ること.*はまだ対応していません/, 'creating a std::runtime_error with new is not supported yet'],
    [cppError, '#include <iostream>\nint main() {\n    auto v = {1, 2, 3};\n    for (int x : v) std::cout << x;\n    return 0;\n}\n', /3行目.*auto の変数を \{ … \} で初期化すること.*はまだ対応していません/, 'initializing an auto variable from a braced list (std::initializer_list) is not supported yet'],
    [cppError, 'int main() {\n    int π = 3;\n    return π;\n}\n', /2行目.*英数字でない文字（π・日本語など）を使った名前 はまだ対応していません/, 'identifiers with non-ASCII characters are not supported yet'],
  ];
  for (const [run, src, ja, en] of cases) {
    const [m, e] = both(run(src));
    assert.match(m, ja);
    assert.equal(e, en);
  }
});
