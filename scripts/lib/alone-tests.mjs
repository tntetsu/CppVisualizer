/**
 * alone-tests.mjs — ほかのテスト・確認と並べずに、単独で流すテスト（HAR-043）
 *
 * 深い再帰の画面のテストは、ブラウザがメモリを多く使う。3 つの確認（coverage:check・test:dom・mutation:check）を同時に流すと、
 * 空きメモリが足りずに時間切れになることがあった（単独では通る）。テストの一覧はここだけに書く。
 *
 * ふだん（npm test・coverage:check・mutation:check）は、ほかのテストが終わってから 1 つずつ流す。
 * 3 つの確認を同時に流すときは --defer-alone で後回しにし、全部が終わってから npm run test:alone で流す。後回しにした
 * coverage:check は印 coverage-part だけを書き、test:alone が通ると印 coverage になる（忘れると commit-gate.py が止める）。
 */
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkStamp, writeStamp } from '../harness-stamp.mjs';

const ROOT = resolve(new URL('../..', import.meta.url).pathname);

export const ALONE_TESTS = ['tests/ui-deep-recursion.test.js'];

/** 並べて流すテスト（tests/ の *.test.js から、単独で流すものを除く） */
export function parallelTests() {
  return readdirSync(join(ROOT, 'tests'), { recursive: true })
    .map(f => `tests/${f}`).filter(f => f.endsWith('.test.js') && !ALONE_TESTS.includes(f)).sort();
}

/** 単独で流すテストを 1 つずつ流す。すべて通れば true */
export function runAlone() {
  return ALONE_TESTS.every((t) => {
    console.log(`${t} を単独で流しています…`);
    return spawnSync('node', ['--test', '--test-reporter=spec', t], { cwd: ROOT, stdio: 'inherit' }).status === 0;
  });
}

/** coverage:check が書く印の名前（単独のテストを後回しにしたら、まだ全部は確かめていない） */
export const coverageStampName = (deferAlone) => deferAlone ? 'coverage-part' : 'coverage';

/** 単独のテストが通ったあと、後回しにした coverage:check の印を仕上げる。今の中身の印がなければ何もせず false */
export function completeCoverage() {
  const r = checkStamp('coverage-part');
  if (!r.ok) return false;
  writeStamp('coverage', { lines: r.stamp.lines }, r.hash);
  return true;
}
