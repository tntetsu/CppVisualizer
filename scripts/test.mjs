/**
 * test.mjs — テストを流す（HAR-043）
 *
 *   node scripts/test.mjs           全テスト（npm test）：並べて流し、終わってから、単独で流すテスト（lib/alone-tests.mjs）を 1 つずつ
 *   node scripts/test.mjs --alone   単独で流すテストだけ（npm run test:alone）。coverage:check・mutation:check を --defer-alone で
 *                                   流したあとに使う：coverage の印を仕上げ、後回しにした、わざと壊す確認（mutation）の通りも流す
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { completeCoverage, parallelTests, runAlone } from './lib/alone-tests.mjs';
import { hashOf } from './harness-stamp.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const node = (...args) => spawnSync('node', args, { cwd: ROOT, stdio: 'inherit' }).status === 0;

if (process.argv.includes('--alone')) {
  const before = hashOf('coverage');
  if (!runAlone()) process.exit(1);
  if (hashOf('coverage') !== before) console.log('確かめている途中でソースが変わったので、印は書かない（もう一度流す）');
  else if (completeCoverage()) console.log('印を書いた（.harness/coverage.json）');
  else console.log('coverage:check -- --defer-alone の印が今の中身と合わないので、coverage の印は書かない');
  process.exit(node('scripts/mutation-check.mjs', '--alone') ? 0 : 1);
}
const parallel = node('--test', ...parallelTests());
const alone = runAlone();
process.exit(parallel && alone ? 0 : 1);
