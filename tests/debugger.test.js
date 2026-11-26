/**
 * debugger.test.js — CDebugger と共通コア・画面（JSVisualizer の TraceBuilder）の組み合わせ
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TraceBuilder } from 'js-visualizer/src/core/trace-builder.js';
import { CDebugger } from '../src/engine/c-debugger.js';

const ROOT = new URL('..', import.meta.url).pathname;
const wrap = (body, pre = '') => `#include <stdio.h>\n${pre}\nint main(void) {\n${body}\n    return 0;\n}\n`;

/** humanStep で止まる所（行:ノード型） */
const stops = (src) => {
  const dbg = new CDebugger(src);
  const out = [];
  while (!dbg.humanStep().done) {
    const e = dbg.getCurrentEvent();
    out.push(`L${e.loc.line}:${e.nodeType}`);
  }
  return { dbg, out };
};

test('for は、宣言・条件・本体・更新で止まる', () => {
  const { out } = stops(wrap('    int s = 0;\n    for (int i = 0; i < 2; i++) {\n        s += i;\n    }'));
  assert.deepEqual(out, [
    'L4:VariableDeclaration',
    'L5:VariableDeclaration', 'L5:BinaryExpression', 'L6:AssignmentExpression', 'L5:UpdateExpression',
    'L5:BinaryExpression', 'L6:AssignmentExpression', 'L5:UpdateExpression', 'L5:BinaryExpression',
    'L8:ReturnStatement',
  ]);
});

test('switch は当てはまった case で止まる（CaseMatch）', () => {
  const { out } = stops(wrap('    int k = 2;\n    switch (k) {\n        case 1: k = 10; break;\n        case 2: k = 20; break;\n    }'));
  assert.deepEqual(out, ['L4:VariableDeclaration', 'L7:CaseMatch', 'L7:AssignmentExpression', 'L9:ReturnStatement']);
});

test('関数の呼び出しは、入る・本体の最初の文・出るで止まる', () => {
  const { out } = stops(wrap('    int y = twice(3);', 'int twice(int x) {\n    return x * 2;\n}'));
  // return は、本体の最初の文として入る所と、値が決まった所（exit）の 2 回
  assert.deepEqual(out, ['L6:CallExpression', 'L3:ReturnStatement', 'L3:ReturnStatement', 'L6:CallExpression', 'L6:VariableDeclaration', 'L7:ReturnStatement']);
});

test('main はフレームとしてコールスタックに積まれ、グローバル変数の初期化はその前', () => {
  const dbg = new CDebugger('int n = 5;\nint main(void) {\n    n++;\n    return 0;\n}\n');
  const first = dbg.trace.find(e => e.nodeType === 'VariableDeclaration' && e.phase === 'exit');
  assert.deepEqual(first.callStack, []);
  const upd = dbg.trace.find(e => e.nodeType === 'UpdateExpression' && e.phase === 'exit');
  assert.deepEqual(upd.callStack.map(f => f.name), ['main']);
  assert.equal(upd.env.at(-1).n, 6);
});

test('変数の型の表（varTypes）がフレームにある（コールスタック・メモリのビューの int x）', () => {
  const dbg = new CDebugger(wrap('    int x = 1;\n    double d = 2;\n    int a[3] = {0};\n    int *p = &x;'));
  const last = dbg.trace.filter(e => e.callStack.length).at(-1);
  assert.deepEqual(last.callStack[0].varTypes, { x: 'int', d: 'double', a: 'int [3]', p: 'int *' });
});

test('記録した値は、その時点の値（あとで配列が変わっても変わらない）', () => {
  const dbg = new CDebugger(wrap('    int a[2] = {1, 2};\n    a[0] = 9;'));
  const decl = dbg.trace.find(e => e.nodeType === 'VariableDeclaration' && e.phase === 'exit');
  assert.deepEqual([...decl.env[0].a], [1, 2]);
});

test('画面の TraceBuilder が全サンプルのトレースを読める', () => {
  const dir = join(ROOT, 'samples/c');
  for (const f of readdirSync(dir).filter(x => x.endsWith('.c'))) {
    const dbg = new CDebugger(readFileSync(join(dir, f), 'utf8'));
    const b = new TraceBuilder(dbg);
    assert.ok(b, f);
  }
});
