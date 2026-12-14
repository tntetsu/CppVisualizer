/**
 * line-state.test.js — 変数の状態の変化の列を本物の C（gcc + gdb）と比べる（開発計画書 6 節）
 *
 * 本物の側（tests/tools/trace_states.py。gdb の Python）は、main から 1 行ずつ進め、止まるたびに、いまのフレームの
 * ローカル変数の値を読み、前回から変わったものを「関数名:変数名=値」として順に記録する。CDebugger 側
 * （tests/tools/state-changes.js）は、トレースのうち同じ時点に当たるイベントで同じように記録する。
 * 出力の比較（oracle.test.js）では見えない、途中の変数の値の誤りを見つけるためのテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cpus } from 'node:os';
import { runC } from '../src/engine/c-debugger.js';
import { stateChanges, threadStateChanges } from './tools/state-changes.js';
import { gdbChanges } from './tools/gdb-states.js';

const ROOT = new URL('..', import.meta.url).pathname;
const files = ['samples/c', 'tests/cases']
  .flatMap(d => readdirSync(join(ROOT, d)).map(f => join(d, f)))
  // exit() で終わるプログラムは対象外（gdb がプログラムの終わりを途中で見失う）
  .filter(f => f.endsWith('.c') && !/exit/.test(f)).sort();

// C++（ADR-009）：C++ のケース・サンプルも g++ + gdb と比べる
const cppFiles = ['tests/cpp-cases', 'samples/cpp'].filter(d => existsSync(join(ROOT, d)))
.flatMap(d => readdirSync(join(ROOT, d)).map(f => join(d, f))).filter(f => f.endsWith('.cpp')).sort();
const isCpp = (f) => f.endsWith('.cpp');

const stdinFile = (f) => join(ROOT, f.replace(/\.cpp$|\.c$/, '.stdin'));
const stdinOf = (f) => (existsSync(stdinFile(f)) ? readFileSync(stdinFile(f), 'utf8') : '');

const results = new Map();
{
  const queue = [...files, ...cppFiles];
  await Promise.all(Array.from({ length: Math.min(cpus().length, 8) }, async () => {
    while (queue.length) {
      const f = queue.shift();
      results.set(f, await gdbChanges(readFileSync(join(ROOT, f), 'utf8'), stdinOf(f), { cpp: isCpp(f) }));
    }
  }));
}

for (const f of [...files, ...cppFiles]) {
  test(`変数の状態の変化：${f}`, () => {
    const expected = results.get(f);
    assert.equal(expected.error, null);
    const src = readFileSync(join(ROOT, f), 'utf8');
    const { trace } = runC(src, { maxSteps: 2_000_000, stdin: stdinOf(f), lang: isCpp(f) ? 'cpp' : 'c' });
    if (!/#include <(thread|future|condition_variable|pthread\.h)>/.test(src)) {
      assert.deepEqual(stateChanges(trace), expected.changes);
      return;
    }
    // スレッド（ADR-048）：本物とエンジンではスレッドをまたいだ順が違うので、スレッドごとの列を比べる（T1 は main、あとは作った順。gdb の番号と同じ）
    const real = {};
    for (const c of expected.changes) { const k = c.indexOf('|'); (real[c.slice(0, k)] ??= []).push(c.slice(k + 1)); }
    const mine = Object.fromEntries(Object.entries(threadStateChanges(trace)).filter(([, v]) => v.length));
    const sorted = (o) => Object.fromEntries(Object.keys(o).sort((a, b) => a.slice(1) - b.slice(1)).map(k => [k, o[k]]));
    assert.deepEqual(sorted(mine), sorted(real));
  });
}
