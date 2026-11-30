/**
 * value-model.test.js — 本物と比べられない所の、決めた形のテスト
 *
 * 画面への値の見せ方（言語プロファイルの valueModel。Phase 0 の仮の形）、%p のアドレスの書き方、
 * エラーの英語表示の切り替え。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cValueModel as vm, localizeCError } from '../src/lang/c.js';
import { runC, CDebugger } from '../src/engine/c-debugger.js';

const prog = (body, pre = '') => `#include <stdio.h>\n#include <stdlib.h>\n${pre}\nint main(void) {\n${body}\n    return 0;\n}\n`;
const out = (src) => Buffer.from(runC(src).stdout).toString();

/** main の最後の時点の変数 */
function lastVars(body, pre = '') {
  const dbg = new CDebugger(prog(body, pre));
  const ev = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  return ev.frameEnvs.at(-1);
}

test('値の種類と書き方：int・double・char・bool・NULL・未初期化', () => {
  const v = lastVars('    int i = 3;\n    double d = 2.5;\n    char c = \'A\';\n    _Bool b = 1;\n    int *p = NULL;\n    int u;');
  assert.deepEqual([vm.kind(v.i), vm.literal(v.i)], ['number', '3']);
  assert.deepEqual([vm.kind(v.d), vm.literal(v.d)], ['number', '2.5']);
  assert.deepEqual([vm.kind(v.c), vm.literal(v.c)], ['string', "'A'"]);
  assert.deepEqual([vm.kind(v.b), vm.literal(v.b)], ['bool', 'true']);
  assert.deepEqual([vm.kind(v.p), vm.literal(v.p)], ['none', 'NULL']);
  assert.deepEqual([vm.kind(v.u), vm.literal(v.u)], ['other', '?']);
});

test('配列・構造体・ポインタ', () => {
  const v = lastVars('    int a[3] = {1, 2, 3};\n    struct P s = {4, 5};\n    int *q = &a[1];\n    int x = 1;\n    int *r = &x;\n    char t[3] = "hi";\n    long l = 10;',
    'struct P { int x; int y; };');
  assert.equal(vm.kind(v.a), 'sequence');
  assert.equal(vm.label(v.a), 'int [3]');
  assert.deepEqual(vm.brackets(v.a), ['{', '}']);
  assert.equal(vm.kind(v.s), 'object');
  assert.deepEqual(vm.entries(v.s).map(([k, x]) => [k, x]), [['x', 4], ['y', 5]]);
  assert.equal(vm.label(v.s), 'struct P');
  assert.equal(vm.length(v.s), 2);
  // ポインタは 1 つの値（指す先を C の式で書く）。メモリのビューは pointer で、指す先へ矢印を引く
  assert.deepEqual([vm.kind(v.q), vm.literal(v.q)], ['string', '&a[1]']);
  assert.equal(vm.pointer(v.q).target, v.a);   // 同じ配列（同じ複製）を指す
  assert.equal(vm.pointer(v.q).key, 1);
  assert.deepEqual([vm.kind(v.r), vm.literal(v.r)], ['string', '&x']);
  assert.deepEqual(vm.pointer(v.r), { variable: 'x', frame: 1 });
  assert.equal(vm.pointer(v.i ?? 3), null);
  assert.deepEqual(vm.entries(v.t).map(([, x]) => vm.literal(x)), ["'h'", "'i'", "'\\0'"]);
  assert.equal(vm.literal(v.l), '10');
});

test('malloc の領域・解放した領域の見出し', () => {
  const dbg = new CDebugger(prog('    int *p = malloc(sizeof(int) * 2);\n    free(p);\n    int z = 0;'));
  const ev = dbg.trace.filter(e => e.callStack.length === 1).at(-1);
  const box = vm.pointer(ev.frameEnvs.at(-1).p).target;
  assert.equal(vm.label(box), 'malloc int [2] (freed)');
  assert.equal(vm.stale(box), true);
  assert.equal(vm.inFrame(box), false);
});

test('%p はアドレスを 16 進で書き、NULL は (nil)。実行のたびに同じ値', () => {
  const src = prog('    int x = 1;\n    int *n = NULL;\n    printf("%p %p\\n", (void *)&x, (void *)n);');
  const a = out(src);
  assert.match(a, /^0x7ffc[0-9a-f]{8} \(nil\)\n$/);
  assert.equal(out(src), a);
});

test('エラーの英語表示（gcc の文面）と、日本語のまま', () => {
  let msg;
  try { runC(prog('    int y = x;')); } catch (e) { msg = e.message; }
  assert.equal(localizeCError(msg, 'ja'), msg);
  assert.equal(localizeCError(msg, 'en'), "Compile error (line 5): 'x' undeclared (first use in this function)");
});

test('まだ対応していない printf・scanf の書式は、説明して止まる', () => {
  assert.throws(() => runC(prog('    int n;\n    printf("%n", &n);')), /printf の書式 %n はまだ対応していません/);
  assert.throws(() => runC(prog('    char s[8];\n    scanf("%[a-z]", s);'), { stdin: 'a' }), /scanf の書式 %\[ はまだ対応していません/);
});

test('値の見せ方の細部：書けない文字・スカラーの要素・ポインタ・構造体の見出し', () => {
  const v = lastVars('    char c = 1;\n    struct P s = {1, 2};\n    int a[2] = {0};\n    int *q = a;\n    double h = 0.5;', 'struct P { int x; int y; };');
  assert.equal(vm.literal(v.c), "'\\x01'");
  assert.deepEqual(vm.entries(v.h), []);
  assert.equal(vm.length(v.h), 0);
  assert.equal(vm.length(v.q), 0);
  assert.equal(vm.shortLabel(v.a), 'int [2]');
  assert.deepEqual(vm.brackets(v.s), ['struct P{', '}']);
  assert.equal(vm.kind(Symbol.iterator), 'other');
  assert.equal(vm.literal(Symbol.iterator), 'Symbol(Symbol.iterator)');
  assert.equal(vm.label({}), 'Object');
  assert.equal(vm.shortLabel({}), 'Object');
  assert.deepEqual(vm.brackets({}), ['{', '}']);
});

test('言語プロファイルの形（画面に渡すもの）', async () => {
  const { createCProfile } = await import('../src/lang/c.js');
  const p = createCProfile({ a: { label: 'A', code: 'int main(void) { return 0; }' } });
  assert.equal(p.id, 'c');
  assert.equal(p.defaultSample, 'a');
  assert.deepEqual(p.sampleGroups, [{ label: '─ Samples ─', keys: ['a'] }]);
  assert.ok(p.editorExtension());
  assert.ok(p.traceRowTypes.exit.includes('CaseMatch'));
  assert.equal(p.varType('x', { varTypes: { x: 'int' } }, []), 'int');
  assert.equal(p.varType('g', null, [{ globalTypes: { g: 'double' } }]), 'double');
  assert.equal(p.varType('z', null, []), null);
  // コード表示の色分け：文字列の中の // をコメントにしない
  const [str, com] = p.syntaxTokens;
  assert.deepEqual('printf("a//b"); // c'.match(str.re), ['"a//b"']);
  assert.deepEqual('printf("a//b"); // c'.replace(str.re, '').match(com.re), ['// c']);
});

test('メモリのビューの C の見せ方：フレームの中の箱・中に描く箱・ポインタの指す先（ADR-005）', () => {
  const v = lastVars('    int m[2][3] = {{1, 2, 3}, {4, 5, 6}};\n    struct T t = {{7, 8}, 9};\n    int *pm = &m[1][2];\n    int *pt = &t.a[1];\n    struct T *ps = &t;\n    char *lit = "ok";\n    int *end = &m[1][3];',
    'struct T { int a[2]; int b; };');
  assert.equal(vm.inFrame(v.m), true);
  assert.equal(vm.embedded(v.m[1]), true);
  assert.equal(vm.stale(v.m), false);
  assert.deepEqual([vm.literal(v.pm), vm.pointer(v.pm).target, vm.pointer(v.pm).key], ['&m[1][2]', v.m[1], 2]);
  assert.deepEqual([vm.literal(v.pt), vm.pointer(v.pt).target, vm.pointer(v.pt).key], ['&t.a[1]', v.t.fields.a, 1]);
  assert.deepEqual([vm.literal(v.ps), vm.pointer(v.ps).target, vm.pointer(v.ps).key], ['&t', v.t, null]);
  assert.equal(vm.literal(v.lit), '→[0]');
  assert.equal(vm.label(vm.pointer(v.lit).target), 'string literal char [3]');
  assert.equal(vm.inFrame(vm.pointer(v.lit).target), false);
  // 配列の 1 つ先（a + n）は、箱の全体を指す。2 次元配列のちょうど 1 つ先は、最後の行の中で 1 つ先と書く（ADR-006）
  assert.deepEqual([vm.literal(v.end), vm.pointer(v.end).target, vm.pointer(v.end).key], ['&m[1][3]', v.m, null]);
});

test('画面から使うデバッガー（言語プロファイルの Debugger）は、画面の言語で解放し忘れを知らせる（ADR-006）', async () => {
  const { createCProfile } = await import('../src/lang/c.js');
  const { getLang } = await import('js-visualizer/src/i18n.js');
  const Debugger = createCProfile({}).Debugger;
  const dbg = new Debugger('#include <stdlib.h>\nint main(void) {\n    int *p = malloc(sizeof(int));\n    *p = 1;\n    return 0;\n}\n');
  const warn = dbg.consoleLogs.filter(l => l.level === 'warn');
  assert.equal(warn.length, 1);
  assert.match(warn[0].text, getLang() === 'en' ? /^warning: memory leak: 4 bytes in 1 block was not freed/ : /^⚠ free していない領域が 1 つあります/);
});

test('C++ 版の画面から使うデバッガーは、C++ として動かし、new で確保した領域の解放し忘れを delete で知らせる（ADR-009）', async () => {
  const { createCppProfile } = await import('../src/lang/cpp.js');
  const { getLang } = await import('js-visualizer/src/i18n.js');
  const Debugger = createCppProfile({}).Debugger;
  const dbg = new Debugger('#include <iostream>\nusing namespace std;\nint main() {\n    int *p = new int(1);\n    cout << *p << endl;\n    return 0;\n}\n');
  assert.equal(dbg.trace.length > 0, true);
  const warn = dbg.consoleLogs.filter(l => l.level === 'warn');
  assert.equal(warn.length, 1);
  assert.match(warn[0].text, getLang() === 'en' ? /^warning: memory leak: 4 bytes in 1 block was not freed/ : /^⚠ delete していない領域が 1 つあります/);
});

test('トレースの変数の値は JSON にできる（画面は値を JSON にして変わったかを比べる。構文木に循環を作らない）', async () => {
  const { readdirSync, readFileSync, existsSync } = await import('node:fs');
  for (const [lang, ext] of [['c', '.c'], ['cpp', '.cpp']]) {
    const dir = new URL(`../samples/${lang}/`, import.meta.url).pathname;
    for (const f of readdirSync(dir).filter(x => x.endsWith(ext))) {
      const stdinFile = `${dir}${f.slice(0, -ext.length)}.stdin`;
      const dbg = new CDebugger(readFileSync(`${dir}${f}`, 'utf8'), { lang, stdin: existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '' });
      for (const e of dbg.trace.filter((_, i) => i % 25 === 0)) {
        for (const env of e.frameEnvs) for (const [k, v] of Object.entries(env)) assert.doesNotThrow(() => JSON.stringify(v), `${f} の ${k}`);
      }
    }
  }
});
