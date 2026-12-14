/**
 * parse.test.js — AST の形（式の優先順位・`@lezer/cpp` で読めない形の扱い）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/engine/parse.js';
import { runC } from '../src/engine/c-debugger.js';

/** 式を、かっこを付けた形で書く */
function show(e) {
  switch (e.type) {
    case 'Identifier': return e.name;
    case 'Literal': return e.raw;
    case 'BinaryExpression': case 'LogicalExpression': case 'AssignmentExpression': return `(${show(e.left)} ${e.operator} ${show(e.right)})`;
    case 'UnaryExpression': return `(${e.operator}${show(e.argument)})`;
    case 'UpdateExpression': return e.prefix ? `(${e.operator}${show(e.argument)})` : `(${show(e.argument)}${e.operator})`;
    case 'ConditionalExpression': return `(${show(e.test)} ? ${show(e.consequent)} : ${show(e.alternate)})`;
    case 'CallExpression': return `${show(e.callee)}(${e.arguments.map(show).join(', ')})`;
    case 'MemberExpression': return e.computed ? `${show(e.object)}[${show(e.property)}]` : `${show(e.object)}${e.arrow ? '->' : '.'}${e.property.name}`;
    case 'CastExpression': return `((${e.targetType.name ?? e.targetType.kind})${show(e.argument)})`;
    case 'SizeofExpression': return `sizeof(${e.argType ? e.argType.name : show(e.argument)})`;
    case 'SequenceExpression': return `(${e.expressions.map(show).join(', ')})`;
  }
  return e.type;
}
const expr = (s) => show(parse(`int f(void) { ${s}; }`).body[0].body.body[0].expression);

// `@lezer/cpp` の木では誤る式（docs/phase0-report.md 4 節）。C の優先順位どおりに読む
const PRECEDENCE = [
  ['*p = 1', '((*p) = 1)'],
  ['*p = *q + 1', '((*p) = ((*q) + 1))'],
  ['(double)a / b', '(((double)a) / b)'],
  ['x = a ? 1 : 2', '(x = (a ? 1 : 2))'],
  ['x = a > b ? a : b', '(x = ((a > b) ? a : b))'],
  ['sizeof a / sizeof a[0]', '(sizeof(a) / sizeof(a[0]))'],
  ['-x++', '(-(x++))'],
  ['x = ~y & 3', '(x = ((~y) & 3))'],
  ['*p++', '(*(p++))'],
  ['&a[1]', '(&a[1])'],
  ['*p->next', '(*p->next)'],
  ['a = b = c', '(a = (b = c))'],
  ['x = n % 2 == 0', '(x = ((n % 2) == 0))'],
  ['!a && b || c', '((((!a) && b)) || c)'.replace('((((!a) && b)) || c)', '(((!a) && b) || c)')],
  ['i = 0, j = 1', '((i = 0), (j = 1))'],
  ['x = 1 << 3 | 1', '(x = ((1 << 3) | 1))'],
];
for (const [src, want] of PRECEDENCE) {
  test(`式の優先順位：${src}`, () => assert.equal(expr(src), want));
}

test('C で C++ のキーワードを変数名にしたプログラムを読める（new・class）', () => {
  const r = runC('#include <stdio.h>\nint main(void) {\n    int new = 1;\n    int class = 2;\n    printf("%d\\n", new + class);\n    return 0;\n}\n');
  assert.equal(Buffer.from(r.stdout).toString(), '3\n');
});

test('a * b; は、a が型でなければ掛け算の式の文', () => {
  const st = parse('int f(int a, int b) { a * b; }').body[0].body.body[0];
  assert.equal(st.type, 'ExpressionStatement');
  assert.equal(show(st.expression), '(a * b)');
});

test('マクロ（引数あり・なし）を字句で展開する', () => {
  const r = runC('#include <stdio.h>\n#define N 3\n#define SQ(x) ((x) * (x))\nint main(void) {\n    printf("%d\\n", SQ(N + 1));\n    return 0;\n}\n');
  assert.equal(Buffer.from(r.stdout).toString(), '16\n');
});

test('まだ対応していない構文は「まだ対応していません」', () => {
  assert.throws(() => parse('int main(void) { void *p = &&x; x: return 0; }'), /ラベルのアドレス（&&名前） はまだ対応していません/);   // goto とラベルは ADR-049 で使えるようになった
  assert.throws(() => parse('union U { int a; };'), /共用体（union） はまだ対応していません/);
  // 配列へのポインタはまだ（関数へのポインタは Phase 6a で対応。ADR-010）
  assert.throws(() => parse('int main(void) { int a[3]; int (*p)[3] = &a; }'), /まだ対応していません/);
});

test('for のかっこの閉じ忘れは、文の形から読んで gcc と同じ場所・文面で知らせる（structure.js）', () => {
  assert.throws(() => parse('int main(void) {\n    for (int i = 0; i < 3; i++ {\n    }\n    return 0;\n}\n'),
    (e) => e.line === 2 && e.message === '構文エラー（2行目）: 「)」が必要です（for のかっこが閉じていません）' && e.gcc === "expected ')' before '{' token");
});

test('文の形の読み方が分からない形（関数へのポインタの宣言）のあとは、誤りの位置と前後の字句で説明する', () => {
  // structure.js がやめたとき。gcc は expected ')' before '{' token だが、ここでは一般的な説明になる（ADR-001 の Phase 2 の追記）
  assert.throws(() => parse('int main(void) {\n    int (*f)(int);\n    int x = 1;\n    if (x > 0 {\n    }\n    return 0;\n}\n'),
    (e) => e.line === 4 && /ここで文法の誤りがあります（「\{」の前後）/.test(e.message));
});

test('文の形の読み方がやめたあと、条件のかっこの中で値が続く誤りは「演算子か ; が必要」と説明する', () => {
  // gcc は expected ')' before numeric constant。受け皿の読み方では値が 2 つ続くことだけを言う（ADR-001 の Phase 2 の追記）
  assert.throws(() => parse('int main(void) {\n    int (*f)(int);\n    int x = 1;\n    if (x 1) {\n    }\n    return 0;\n}\n'),
    (e) => e.line === 4 && e.message === '構文エラー（4行目）: 「1」の前に演算子か「;」が必要です');
});

test('文の形の読み方がやめたあとも、for の中の誤りで、関数の先頭の正しい宣言を誤りとしない', () => {
  // 以前は、誤りを含む文を探して関数の定義まで上がり、int i = 0, x = 1; を読み直して誤りとしていた（ADR-001 の Phase 2 の追記）
  assert.throws(() => parse('int main(void) {\n    int i = 0, x = 1;\n    int (*f)(int);\n    for (i = 0; i < 3; i++ {\n    }\n    return 0;\n}\n'),
    (e) => e.line === 4);
});
