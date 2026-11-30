/**
 * eval-order.test.js — 本物と比べるプログラムに、1 つの呼び出しの引数の中で 2 つ以上の関数を呼ぶ式がないこと（HAR-018）
 *
 * C・C++ では、関数の引数（printf("%d %d", f(), g())）をどちらから評価するかが決まっていない（未規定）。
 * gcc は引数を右から評価し、エンジンは左から評価する（ADR-003）。順が違うと、関数の呼び出しの順・変数の状態の変化の列が
 * 本物と食い違うので、本物と比べるプログラムに入れない（CLAUDE.md の「評価の順序」）。文に分けて書く
 * （int x = f(); int y = g(); printf("%d %d", x, y);）。
 * 二項演算子の左右（fib(n - 1) + fib(n - 2)）も未規定だが、gcc（-O0）は左から評価し、エンジンと同じになる（比較のテストが
 * 一致する）ので数えない。C++ の << のつながりは、C++17 では左から決まっている。
 *
 * 数えるのは、ユーザーの関数（関数へのポインタを通した呼び出し・メンバー関数・コンストラクタ・new を含む）を呼ぶ式。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from '../src/engine/parse.js';
import { check } from '../src/engine/check.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
// 式の子（検査が付けた印（宣言・型への参照）はたどらない）
const EXPR_KEYS = ['argument', 'arguments', 'left', 'right', 'callee', 'object', 'property', 'test', 'consequent', 'alternate',
  'expressions', 'elements', 'args', 'init', 'expression'];
const kidsOf = (n) => EXPR_KEYS.flatMap(k => (Array.isArray(n[k]) ? n[k] : n[k] && typeof n[k] === 'object' ? [n[k]] : []));

/** 式の木の中で、ユーザーの関数を呼んでいるか */
function callsUser(n) {
  if (!n || typeof n !== 'object') return false;
  if (Array.isArray(n)) return n.some(callsUser);
  if (n.type === 'CallExpression' && !n.callee?.builtin && !n.callee?.cppFunc && !n.stringMethod && !n.vectorMethod && !n.mapMethod && !n.excWhat) return true;
  if (n.type === 'ConstructExpression' || n.type === 'NewExpression') return true;
  return kidsOf(n).some(callsUser);
}

/** 1 つの呼び出しの引数（と、関数へのポインタの呼び出し先）のうち、2 つ以上がユーザーの関数を呼ぶ式（行番号） */
export function unsequencedCalls(ast) {
  const found = [];
  const seen = new Set();
  const walk = (n) => {
    if (!n || typeof n !== 'object' || seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'CallExpression') {
      const parts = [...(n.indirect ? [n.callee] : []), ...(n.arguments ?? [])];
      if (parts.filter(callsUser).length >= 2) found.push(`${n.loc?.line}行目`);
    }
    // 文の中の式（宣言の初期化子・式の文・return・if の条件など）へも下りる
    for (const k of [...EXPR_KEYS, 'body', 'declarations', 'consequent', 'alternate', 'update', 'cases', 'block', 'handler', 'finalizer']) {
      const v = n[k];
      if (v && typeof v === 'object') walk(v);
    }
  };
  walk(ast.body);
  return found;
}

const find = (src, lang = 'c') => { const ast = parse(src, { lang }); check(ast); return unsequencedCalls(ast); };

const dirs = [['tests/cases', '.c', 'c'], ['samples/c', '.c', 'c'], ['tests/cpp-cases', '.cpp', 'cpp'], ['samples/cpp', '.cpp', 'cpp']];
for (const [dir, ext, lang] of dirs) {
  if (!existsSync(join(ROOT, dir))) continue;
  for (const f of readdirSync(join(ROOT, dir)).filter(x => x.endsWith(ext)).sort()) {
    test(`HAR-018：1 つの呼び出しの引数の中で 2 つ以上の関数を呼ばない：${dir}/${f}`, () => {
      assert.deepEqual(find(readFileSync(join(ROOT, dir, f), 'utf8'), lang), []);
    });
  }
}

test('HAR-018：見つける例（引数の中の 2 つの呼び出し）と、見逃してよい例（f() + g()・<< のつながり・1 つだけ）', () => {
  const body = (b) => `#include <stdio.h>\nint f(void) {\n    return 1;\n}\nint g(void) {\n    return 2;\n}\nint main(void) {\n${b}\n    return 0;\n}\n`;
  assert.deepEqual(find(body('    printf("%d %d", f(), g());')), ['9行目']);
  assert.deepEqual(find(body('    printf("%d", f() + g());')), []);
  // 宣言の初期化子・if・for の中・関数へのポインタの呼び出しの中も見る
  assert.deepEqual(find(body('    int h = f();\n    if (h) {\n        for (int i = 0; i < 1; i++) {\n            int y = (f() + 1, printf("%d %d", g(), f()));\n        }\n    }')), ['12行目']);
  assert.deepEqual(find(body('    int (*p)(void) = f;\n    int y = printf("%d %d", p(), g());')), ['10行目']);
  assert.deepEqual(find(body('    int x = f() + g();\n    printf("%d %d", x, f());')), []);
  const cpp = '#include <iostream>\nusing namespace std;\nint f() {\n    return 1;\n}\nint main() {\n    cout << f() << f() << endl;\n    return 0;\n}\n';
  assert.deepEqual(find(cpp, 'cpp'), []);
});
