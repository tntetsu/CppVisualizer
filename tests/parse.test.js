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
  assert.throws(() => parse('int main(void) { goto x; }'), /goto はまだ対応していません/);
  assert.throws(() => parse('union U { int a; };'), /共用体（union） はまだ対応していません/);
  assert.throws(() => parse('int main(void) { int (*f)(int); }'), /まだ対応していません/);
});

test('分類できない構文エラーは、位置と前後の字句で説明する（gcc の文面に合わせるのは Phase 2）', () => {
  assert.throws(() => parse('int main(void) {\n    for (int i = 0; i < 3; i++ {\n    }\n    return 0;\n}\n'),
    (e) => e.line === 2 && /ここで文法の誤りがあります（「\{」の前後）/.test(e.message));
});
