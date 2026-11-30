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

// 継承は黙って読み飛ばしていた（class B : public A の A のフィールドが B になかった）。ほかは紛らわしい構文エラーだった（ADR-009 の追記 5d）
test('まだ対応していない：継承・virtual・friend・演算子の多重定義・テンプレート・ラムダ式・名前空間', () => {
  const cases = [
    ['class A {\npublic:\n    int x;\n};\nclass B : public A {\npublic:\n    int y;\n};', '    B b;\n    b.x = 1;\n    cout << b.x << endl;', /クラスの継承（class B : public A） はまだ対応していません/, ': public'],
    ['class A {\npublic:\n    virtual int f() {\n        return 1;\n    }\n};', '    A a;\n    cout << a.f() << endl;', /仮想関数（virtual） はまだ対応していません/, 'virtual'],
    ['class A {\n    friend void g();\n    int x;\n};', '', /friend はまだ対応していません/, 'friend'],
    ['struct P {\n    int x;\n};\nP operator+(P a, P b) {\n    P r = {a.x + b.x};\n    return r;\n}', '    P a = {1};\n    P c = a + a;\n    cout << c.x << endl;', /演算子の多重定義（operator\+ など） はまだ対応していません/, 'operator'],
    ['template <typename T>\nT twice(T x) {\n    return x * 2;\n}', '    cout << twice(3) << endl;', /テンプレートの定義（template <…>） はまだ対応していません/, 'template'],
    ['', '    auto f = [](int x) { return x * 2; };\n    cout << f(3) << endl;', /ラムダ式 はまだ対応していません/, '[]'],
    ['namespace my {\nint f() {\n    return 1;\n}\n}', '    cout << my::f() << endl;', /名前空間の定義（namespace） はまだ対応していません/, 'namespace my'],
  ];
  for (const [pre, body, re, mark] of cases) {
    const src = prog(body, pre);
    const e = unsupported(src);
    assert.match(e.message, re);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1, e.message);   // 目印の書いてある行
    assert.match(e.gcc, /not supported yet/);
  }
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

// 関数を値として使う所の守り（ADR-010）：型の決まらない所の多重定義した関数の名前、宣言だけの関数
test('関数の名前を値として使う：型の決まらない多重定義は止める。宣言だけの関数は「定義がありません」', () => {
  const ov = 'int twice(int x) {\n    return x * 2;\n}\ndouble twice(double x) {\n    return x * 2;\n}';
  let e = null;
  try { runC(prog('    if (twice != nullptr) {\n        cout << "x" << endl;\n    }', ov), { lang: 'cpp' }); } catch (x) { e = x; }
  assert.match(e.message, /多重定義した関数 twice を値として使うときは/);
  assert.equal(e.loc.line, 10);
  e = null;
  try { runC('int f(int x);\nint main(void) {\n    int (*p)(int) = f;\n    return p(1);\n}\n'); } catch (x) { e = x; }
  assert.match(e.message, /関数 f は宣言だけで、定義（本体）がありません/);
  assert.equal(e.gcc, "undefined reference to `f'");
});
