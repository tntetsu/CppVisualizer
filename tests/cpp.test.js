/**
 * cpp.test.js — C++（ADR-009）のうち、本物の g++ と比べられないもの
 *
 * - まだ対応していない書き方は「まだ対応していません」で止める（g++ は通す）
 * - cerr への出力は、コンソールには出すが、標準出力（本物と比べる出力）には入れない
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC } from '../src/engine/c-debugger.js';
import { runGpp } from './tools/gcc-oracle.js';

const prog = (body, pre = '') => `#include <iostream>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
const unsupported = (src) => {
  assert.equal(runGpp(src).compileError, null, 'g++ が通さない');
  try { runC(src, { lang: 'cpp' }); } catch (e) { return e; }
  assert.fail('止まらなかった');
};

test('まだ対応していない：参照を返す関数', () => {
  const e = unsupported(prog('    int x = 1;\n    first(x) = 2;\n    cout << x << endl;', 'int &first(int &a) {\n    return a;\n}'));
  assert.match(e.message, /参照を返す関数は、まだ対応していません/);
});

test('まだ対応していない：using namespace std; のほかの using', () => {
  const e = unsupported('#include <iostream>\nusing std::cout;\nint main() {\n    cout << 1;\n    return 0;\n}\n');
  assert.match(e.message, /using（using std::cout;） はまだ対応していません/);
});

test('cerr：コンソールには出すが、標準出力には入れない', () => {
  const r = runC(prog('    cout << "out" << endl;\n    cerr << "err" << endl;'), { lang: 'cpp' });
  assert.equal(Buffer.from(r.stdout).toString(), 'out\n');
  assert.equal(r.consoleLogs.map(l => l.text + (l.eol ? '\n' : '')).join(''), 'out\nerr\n');
});

test('まだ対応していない：std::string のメソッド（insert など）', () => {
  const e = unsupported('#include <string>\nusing namespace std;\nint main() {\n    string s = "ac";\n    s.insert(1, "b");\n    return 0;\n}\n');
  assert.match(e.message, /文字列のメソッド insert は、まだ対応していません/);
});
