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

test('まだ対応していない：vector・map のメソッド、sort の比べ方の関数、map のキーの型', () => {
  const v = (body, pre = '') => `#include <vector>\n#include <map>\n#include <algorithm>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
  assert.match(unsupported(v('    vector<int> a = {1};\n    a.insert(a.begin(), 2);')).message, /vector のメソッド insert は、まだ対応していません/);
  assert.match(unsupported(v('    map<int, int> m;\n    m.find(1);')).message, /map のメソッド find は、まだ対応していません/);
  assert.match(unsupported(v('    vector<int> a = {2, 1};\n    sort(a.begin(), a.end(), greater<int>());')).message, /テンプレート greater<…> はまだ対応していません/);
  assert.match(unsupported(v('    vector<int> a = {2, 1};\n    sort(a.begin(), a.end(), cmp);', 'bool cmp(int x, int y) {\n    return x > y;\n}')).message, /比べ方の関数はまだ対応していません/);
  assert.match(unsupported(v('    map<vector<int>, int> m;')).message, /map のキーにできるのは数と文字列です/);
});

test('vector・sort の使い方の誤り：日本語の説明で止める（g++ のテンプレートの長い文面とは比べない）', () => {
  const v = (body, pre = '') => `#include <vector>\n#include <algorithm>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
  const err = (src) => { try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };
  assert.match(err(v('    vector<int> a = {1}, b = {2};\n    sort(a.begin(), b.end());')).message, /同じ vector で書きます/);
  assert.match(err(v('    vector<int> a = {1};\n    int x = 1;\n    sort(a.begin(), &x);')).message, /範囲が正しくありません/);
  assert.match(err(v('    vector<P> a;\n    sort(a.begin(), a.end());', 'struct P {\n    int x;\n};')).message, /sort で並べられるのは数と文字列です/);
  assert.match(err(v('    vector<int> a(1, 2, 3);')).message, /要素の数（と、入れる値）を書きます/);
  assert.match(err(v('    vector<int> a;\n    a.push_back();')).message, /a\.push_back の引数の数が合いません|v\.push_back の引数の数が合いません/);
});
