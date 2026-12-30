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

test('参照を返す関数（Phase 8 で対応）：呼び出しに代入すると、参照の先の変数が変わる', () => {
  const r = runC(prog('    int x = 1;\n    first(x) = 2;\n    cout << x << endl;', 'int &first(int &a) {\n    return a;\n}'), { lang: 'cpp' });
  assert.equal(Buffer.from(r.stdout).toString(), '2\n');
});

test('まだ対応していない：using namespace std; のほかの using', () => {
  const e = unsupported('#include <iostream>\nusing std::cout;\nint main() {\n    cout << 1;\n    return 0;\n}\n');
  assert.match(e.message, /using（using std::cout;） はまだ対応していません/);
});

// テンプレート（ADR-018。台帳 XR-025）：関数テンプレートとクラステンプレート（メンバー関数はクラスの中）の外の書き方は止める（g++ は通す）
test('ADR-018：まだ対応していないテンプレートの書き方', () => {
  const cases = [
    ['template <int N>\nint times(int x) {\n    return x * N;\n}', '    cout << times<3>(2) << endl;', /型でないテンプレートの引数（int N。型パラメータは typename T・class T だけ） はまだ対応していません/, 'template <int N>'],
    ['template <typename T = int>\nT zero() {\n    return T();\n}', '    cout << zero() << endl;', /既定の型引数（typename T = int） はまだ対応していません/, 'template <typename T = int>'],
    ['template <typename T>\nT twice(T x) {\n    return x * 2;\n}\ntemplate <>\nint twice(int x) {\n    return x + x;\n}', '    cout << twice(3) << endl;', /テンプレートの特殊化（template <>） はまだ対応していません/, 'template <>'],
    ['template <typename T>\nclass Box {\npublic:\n    T v;\n    T get();\n};\ntemplate <typename T>\nT Box<T>::get() {\n    return v;\n}', '    Box<int> b;\n    b.v = 1;\n    cout << b.get() << endl;', /クラスの外での、クラステンプレートのメンバー関数の定義（メンバー関数はクラスの中で定義します） はまだ対応していません/, 'T Box<T>::get'],
    ['template <typename T>\nT twice(T x) {\n    return x * 2;\n}\ntemplate <typename T>\nT twice(T x, T y) {\n    return x * y;\n}', '    cout << twice(3) << endl;', /関数テンプレートの多重定義（同じ名前 twice の関数テンプレートを 2 つ書くこと） はまだ対応していません/, 'T twice(T x, T y)'],
    ['template <typename T>\nT twice(T x) {\n    return x * 2;\n}\ndouble twice(double x) {\n    return x + x;\n}', '    cout << twice(3) << endl;', /関数テンプレートと同じ名前（twice）の関数・変数 はまだ対応していません/, 'double twice'],
    ['template <typename T>\nT twice(T x) {\n    return x * 2;\n}', '    int (*f)(int) = twice;\n    cout << f(3) << endl;', /関数テンプレート twice を、呼び出さずに値として使うこと はまだ対応していません/, '= twice'],
    ['template <typename T>\nclass Box;', '', /クラステンプレートの宣言だけ（template <typename T> class Stack;） はまだ対応していません/, 'class Box;'],
  ];
  for (const [pre, body, re, mark] of cases) {
    const src = prog(body, pre);
    const e = unsupported(src);
    assert.match(e.message, re);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1, e.message);
    assert.match(e.gcc, /not supported yet/);
  }
});

// 継承は黙って読み飛ばしていた（class B : public A の A のフィールドが B になかった）。ほかは紛らわしい構文エラーだった（ADR-009 の追記 5d）
test('まだ対応していない：多重継承・private の継承・仮想関数のない基底クラスへの仮想関数・friend・名前空間', () => {
  const cases = [
    ['class A {\npublic:\n    int x;\n};\nclass C {\npublic:\n    int z;\n};\nclass B : public A, public C {\npublic:\n    int y;\n};', '    B b;\n    b.x = 1;\n    cout << b.x << endl;', /多重継承（基底クラスを 2 つ以上書くこと） はまだ対応していません/, ': public'],
    ['class A {\npublic:\n    int x;\n};\nclass B : private A {\npublic:\n    int y;\n};', '    B b;\n    b.y = 1;\n    cout << b.y << endl;', /private の継承（public で継承します） はまだ対応していません/, ': private'],
    ['class A {\npublic:\n    int x;\n};\nclass B : public A {\npublic:\n    virtual int f() {\n        return 1;\n    }\n};', '    B b;\n    cout << b.f() << endl;', /仮想関数のないクラスを基底にして、派生クラスで仮想関数を足すこと/, 'class B'],
    ['class A {\n    friend void g();\n    int x;\n};', '', /friend はまだ対応していません/, 'friend'],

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

test('ADR-014：sort に渡す関数オブジェクトのうち、フィールドを書き換えうるもの・デストラクタのあるものは、まだ対応していない（sort はコピーを使う）', () => {
  const pre = '#include <vector>\n#include <algorithm>\nstruct Count {\n    int n = 0;\n    bool operator()(int a, int b) {\n        n++;\n        return a < b;\n    }\n};\nstruct Bye {\n    ~Bye() {\n        cout << "bye" << endl;\n    }\n    bool operator()(int a, int b) const {\n        return a < b;\n    }\n};';
  const e = unsupported(prog('    vector<int> v = {2, 1};\n    Count c;\n    sort(v.begin(), v.end(), c);', pre));
  assert.match(e.message, /operator\(\) に const を付けます（sort は関数オブジェクトのコピーを使うので/);
  assert.match(e.gcc, /not supported yet/);
  const e2 = unsupported(prog('    vector<int> v = {2, 1};\n    sort(v.begin(), v.end(), Bye());', pre));
  assert.match(e2.message, /デストラクタのある関数オブジェクト（Bye）を sort に渡すことは、まだ対応していません/);
  // フィールドがなければ、const のない operator() でもよい（コピーしても同じ）
  const ok = runC(prog('    vector<int> v = {2, 3, 1};\n    sort(v.begin(), v.end(), Less());\n    cout << v[0] << v[1] << v[2] << endl;', '#include <vector>\n#include <algorithm>\nstruct Less {\n    bool operator()(int a, int b) {\n        return a < b;\n    }\n};'), { lang: 'cpp' });
  assert.equal(Buffer.from(ok.stdout).toString(), '123\n');
});

test('ADR-014：private の operator() を sort に渡すと止める（g++ はライブラリの中で同じ文面。required from here がこの行）', () => {
  const src = '#include <vector>\n#include <algorithm>\nusing namespace std;\nclass Cmp {\n    bool operator()(int a, int b) const {\n        return a < b;\n    }\n};\nint main() {\n    vector<int> v = {2, 1};\n    sort(v.begin(), v.end(), Cmp());\n    return 0;\n}\n';
  const g = runGpp(src);
  assert.match(g.compileError ?? '', /'bool Cmp::operator\(\)\(int, int\) const' is private within this context|‘bool Cmp::operator\(\)\(int, int\) const’ is private within this context/);
  let e = null;
  try { runC(src, { lang: 'cpp' }); } catch (err) { e = err; }
  assert.ok(e, '止まらなかった');
  assert.match(e.message, /Cmp::operator\(\) は private なので、sort から呼べません/);
  assert.equal(e.gcc, "'bool Cmp::operator()(int, int) const' is private within this context");
  assert.equal(e.loc.line, 11);
});

test('ADR-015：まだ対応していない：数の型でない型への型変換の演算子・クラスの外での定義・数の型でない型への static_cast', () => {
  const cases = [
    ['#include <string>\nclass N {\npublic:\n    operator string() const {\n        return "n";\n    }\n};', '    N n;\n    string s = n;', /数の型でない型（string）への型変換の演算子 はまだ対応していません/, 'operator string'],
    ['class M {\n    int v = 1;\npublic:\n    operator int() const;\n};\nM::operator int() const {\n    return v;\n}', '    M m;\n    int x = m;\n    cout << x << endl;', /operator int\(\) const; はまだ対応していません/, 'operator int() const;'],
    ['', '    int a = 1;\n    void *p = &a;\n    int *q = static_cast<int *>(p);\n    cout << *q << endl;', /数の型でない型（int \*）への static_cast はまだ対応していません/, 'static_cast'],
  ];
  for (const [pre, body, re, mark] of cases) {
    const src = prog(body, pre);
    const e = unsupported(src);
    assert.match(e.message, re);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1, e.message);
  }
});

test('cerr：コンソールには出すが、標準出力には入れない', () => {
  const r = runC(prog('    cout << "out" << endl;\n    cerr << "err" << endl;'), { lang: 'cpp' });
  assert.equal(Buffer.from(r.stdout).toString(), 'out\n');
  assert.equal(r.consoleLogs.map(l => l.text + (l.eol ? '\n' : '')).join(''), 'out\nerr\n');
});

test('まだ対応していない：std::string のメソッド（insert など）', () => {
  const e = unsupported('#include <string>\nusing namespace std;\nint main() {\n    string s = "ac";\n    s.insert(1, "b");\n    return 0;\n}\n');
  assert.match(e.message, /string の insert は C\+\+ にはありますが、このツールはまだ対応していません/);
});

test('まだ対応していない：vector・map のメソッド、greater<int>()、map のキーの型', () => {
  const v = (body, pre = '') => `#include <vector>\n#include <map>\n#include <algorithm>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
  // a.insert(a.begin(), 2)・m.find(1) は ADR-038 で動くようにした
  assert.match(unsupported(v('    vector<int> a = {1};\n    a.insert(a.begin(), {1, 2});')).message, /v\.insert\(位置, \{ … \}\) はまだ対応していません/);
  assert.match(unsupported(v('    map<int, int> m;\n    m.equal_range(1);')).message, /map の equal_range は C\+\+ にはありますが、このツールはまだ対応していません/);
  assert.match(unsupported(v('    vector<int> a = {2, 1};\n    sort(a.begin(), a.end(), greater<int>());')).message, /テンプレート greater<…> はまだ対応していません/);
  assert.match(unsupported(v('    map<vector<int>, int> m;')).message, /map のキーにできるのは数・文字列・pair です/);
});

test('vector・sort の使い方の誤り：日本語の説明で止める（g++ のテンプレートの長い文面とは比べない）', () => {
  const v = (body, pre = '') => `#include <vector>\n#include <algorithm>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
  const err = (src) => { try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };
  // 別々の vector の begin()・end()：g++ は通すので、実行時に止める（-D_GLIBCXX_DEBUG と同じ。ADR-038）
  assert.match(err(v('    vector<int> a = {1}, b = {2};\n    sort(a.begin(), b.end());')).message, /別々のコンテナのイテレーター/);
  assert.match(err(v('    vector<int> a = {1};\n    int x = 1;\n    sort(a.begin(), &x);')).message, /範囲が正しくありません/);
  assert.match(err(v('    vector<P> a;\n    sort(a.begin(), a.end());', 'struct P {\n    int x;\n};')).message, /sort で並べられるのは数と文字列です/);
  assert.match(err(v('    vector<int> a(1, 2, 3);')).message, /要素の数（と、入れる値）か、範囲（v\.begin\(\), v\.end\(\)）を書きます/);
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

// ラムダ式（Phase 6b。ADR-010 の追記）のうち、まだ扱わない書き方
test('まだ対応していない：mutable・auto の引数・this のキャプチャ・メンバー関数の中・関数へのポインタへの変換', () => {
  const cases = [
    ['', '    int k = 1;\n    auto f = [k]() mutable {\n        k++;\n        return k;\n    };\n    cout << f() << endl;', /mutable のラムダ式 はまだ対応していません/],
    ['', '    auto f = [](auto x) {\n        return x;\n    };\n    cout << f(1) << endl;', /auto の引数のラムダ式（ジェネリックラムダ） はまだ対応していません/],
    ['class C {\n    int v;\npublic:\n    C() : v(1) {}\n    int get() {\n        auto f = [this]() {\n            return v;\n        };\n        return f();\n    }\n};', '    C c;\n    cout << c.get() << endl;', /ラムダ式のこのキャプチャ/],
    ['class C {\npublic:\n    int get() {\n        auto f = []() {\n            return 1;\n        };\n        return f();\n    }\n};', '    C c;\n    cout << c.get() << endl;', /メンバー関数の中のラムダ式は、まだ対応していません/],
    ['', '    int (*f)(int) = [](int x) {\n        return x;\n    };\n    cout << f(1) << endl;', /ラムダ式の値は、auto の変数に入れるか、sort に渡して使います/],
  ];
  for (const [pre, body, re] of cases) assert.match(unsupported(prog(body, pre)).message, re);
});

test('sort の比べ方の関数が「より小さい」になっていない（<=）と、範囲の外へ進む所で止める（本物は範囲の外を読む）', () => {
  const src = prog('    vector<int> v(40, 7);\n    sort(v.begin(), v.end(), [](int a, int b) {\n        return a <= b;\n    });', '#include <vector>\n#include <algorithm>');
  let e = null;
  try { runC(src, { lang: 'cpp' }); } catch (x) { e = x; }
  assert.match(e.message, /sort の比べ方の関数が「より小さい」の形になっていないため/);
  assert.equal(e.cause.kind, 'out-of-bounds');
});

test('sort の比べ方の関数の誤り：引数の数・型の合わない関数・関数でないもの・デストラクタのあるクラス（ADR-010 の追記）', () => {
  const v = (body, pre = '') => `#include <vector>\n#include <algorithm>\n#include <string>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
  const err = (src) => { try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };
  assert.match(err(v('    vector<int> a = {2, 1};\n    sort(a.begin());')).message, /sort には範囲（v\.begin\(\), v\.end\(\)）と、比べ方の関数を渡します/);
  assert.match(err(v('    vector<int> a = {2, 1};\n    sort(a.begin(), a.end(), byLen);', 'bool byLen(string x, string y) {\n    return x.size() < y.size();\n}')).message,
    /sort の比べ方の関数は、要素（int）を 2 つ受け取って bool を返す関数にします（bool \(string, string\) は合いません/);
  assert.match(err(v('    vector<int> a = {2, 1};\n    sort(a.begin(), a.end(), 3);')).message, /関数ではありません/);
  const cls = 'class T {\npublic:\n    int v;\n    ~T() {\n    }\n};\nbool lt(const T &a, const T &b) {\n    return a.v < b.v;\n}';
  assert.match(unsupported(v('    vector<T> a(2);\n    sort(a.begin(), a.end(), lt);', cls)).message, /コピーのコンストラクタ・デストラクタのあるクラス（T）の sort は、まだ対応していません/);
});

test('演算子の多重定義の誤り：private の演算子の関数・cout に書けない vector（ADR-012）', () => {
  const err = (src) => { try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };
  const pre = 'class V {\n    int x;\n    V operator+(const V &o) const {\n        return o;\n    }\npublic:\n    V() : x(1) {}\n};';
  assert.equal(err(prog('    V a;\n    V b = a + a;', pre)).gcc, "'V V::operator+(const V&) const' is private within this context");
  assert.match(err(prog('    vector<int> v = {1};\n    cout << v << endl;', '#include <vector>')).message, /vector<int> の値は cout に書けません/);
});

test('参照を返す関数の誤り：関数の中の変数・一時的な値への参照（g++ は警告。使うと結果が決まらないので止める。Phase 8）', () => {
  const err = (src) => { assert.equal(runGpp(src).compileError, null, 'g++ が通さない'); try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };
  const e1 = err(prog('    int y = bad();\n    cout << y << endl;', 'int &bad() {\n    int x = 1;\n    return x;\n}'));
  assert.equal(e1.gcc, "reference to local variable 'x' returned");
  assert.equal(e1.loc.line, 5);
  const e2 = err(prog('    cout << tmp(2) << endl;', 'const int &tmp(int a) {\n    return a + 1;\n}'));
  assert.equal(e2.gcc, 'returning reference to temporary');
  // 名前でない形（配列の要素）：使った所で、終わった関数の変数として止める
  const e3 = err(prog('    int y = bad();\n    cout << y << endl;', 'int &bad() {\n    int a[2] = {1, 2};\n    return a[0];\n}'));
  assert.equal(e3.cause?.kind, 'dangling');
});

// 写すコンストラクタ（ADR-020）：書いた写すコンストラクタを呼べない所で写すときは、黙って写さず止める（g++ は通す）
test('ADR-020：写すコンストラクタのあるクラスを、まだ写せない所で写す', () => {
  const pre = 'class C {\npublic:\n    C() {\n    }\n    C(const C &o) {\n        cout << "copy" << endl;\n    }\n};';
  const cases = [
    ['    vector<C> v;', /写すコンストラクタのあるクラス（C）を vector・map の要素にすること はまだ対応していません/, 'vector<C>'],
    ['    C a[2];\n    for (C x : a) {\n        cout << 1 << endl;\n    }', /範囲 for で値として受け取ること はまだ対応していません/, 'for (C x'],
    ['    C c;\n    auto f = [c]() {\n        return 1;\n    };\n    cout << f() << endl;', /ラムダ式で値としてキャプチャすること はまだ対応していません/, '[c]'],
    ['    C c;\n    try {\n        throw c;\n    } catch (C &e) {\n        cout << 1 << endl;\n    }', /throw で投げること はまだ対応していません/, 'throw c'],
    ['    try {\n        throw C();\n    } catch (C e) {\n        cout << 1 << endl;\n    }', /値として catch すること はまだ対応していません/, 'catch (C e)'],
  ];
  for (const [body, re, mark] of cases) {
    const src = prog(body, `#include <vector>\n${pre}`);
    const e = unsupported(src);
    assert.match(e.message, re);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1, e.message);
    assert.match(e.gcc, /not supported yet/);
  }
});

// メンバーの初期値・{ } の初期化（ADR-022）：まだ対応していない書き方は、誤りとせず止める（g++ は通す）
test('ADR-022：まだ対応していないメンバーの初期値・{ } の初期化', () => {
  const pre = 'class C {\npublic:\n    C() {\n    }\n};\nstruct V {\n    int x;\n};\nclass K {\npublic:\n    K(V v) : n(v.x) {\n    }\n    int n;\n};';
  const cases = [
    ['struct B {\n    C items[2] = {};\n};', '    B b;', /クラスの配列のフィールドの初期値（items = \{ … \}。コンストラクタの本体で値を入れます） はまだ対応していません/, 'C items[2]'],
    ['struct B {\n    char s[8] = "hi";\n};', '    B b;\n    cout << b.s << endl;', /配列のフィールドの初期値（s。数の 1 次元の配列を \{ \} で初期化するものだけに対応しています） はまだ対応していません/, 'char s[8]'],
    ['struct B {\n    int m[2][2] = {{1, 2}, {3, 4}};\n};', '    B b;\n    cout << b.m[1][1] << endl;', /配列のフィールドの初期値（m。/, 'int m[2][2]'],
    ['struct B {\n    K kk{{3}};\n};', '    B b;\n    cout << b.kk.n << endl;', /コンストラクタの引数に \{ … \} を書くこと（kk。/, 'K kk{{3}}'],
    ['', '    K k{{3}};\n    cout << k.n << endl;', /コンストラクタの引数に \{ … \} を書くこと（k。引数の型の名前を付けて書きます） はまだ対応していません/, 'K k{{3}}'],
  ];
  for (const [more, body, re, mark] of cases) {
    const src = prog(body, `${pre}\n${more}`);
    const e = unsupported(src);
    assert.match(e.message, re);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1, e.message);
    assert.match(e.gcc, /not supported yet/);
  }
});

// static のメンバー（ADR-023）：まだ対応していない書き方は、誤りとせず止める（g++ は通す）
test('ADR-023：まだ対応していない static のメンバー', () => {
  const cases = [
    ['template <typename T>\nclass Box {\npublic:\n    static inline int n = 0;\n    T v;\n};', '    Box<int> b;\n    b.v = 1;\n    cout << b.v << endl;', /クラステンプレートの static のメンバー はまだ対応していません/, 'static inline'],
    ['#include <string>\nclass Box {\npublic:\n    static string name;\n};\nstring Box::name = "x";', '    cout << Box::name << endl;', /数の型でない static のメンバー（name） はまだ対応していません/, 'static string'],
    ['class Box {\npublic:\n    static int n;\n};\nint Box::n = 1;\nBox make() {\n    return Box();\n}', '    cout << make().n << endl;', /変数でない式から static のメンバーを使うこと（Box::n と書きます） はまだ対応していません/, 'make().n'],
  ];
  for (const [pre, body, re, mark] of cases) {
    const src = prog(body, pre);
    const e = unsupported(src);
    assert.match(e.message, re);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1, e.message);
    assert.match(e.gcc, /not supported yet/);
  }
});

// g++ は警告だけで通すが、エンジンは止める（大域の変数はキャプチャしなくても使える。tests/stricter/ と同じ考え。ADR-004 の追記）
test('大域の変数をキャプチャすると止める（g++ は警告 capture of variable … with non-automatic storage duration）', () => {
  const src = prog('    auto f = [g]() {\n        return g;\n    };\n    cout << f() << endl;', 'int g = 1;');
  const e = unsupported(src);
  assert.match(e.message, /g はキャプチャできません/);
  assert.equal(e.gcc, "capture of variable 'g' with non-automatic storage duration");
  assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes('[g]')) + 1);
});

// const の vector・配列の並べ替え（ADR-025）：g++ はライブラリ（<algorithm>）の中の書き換えで止める。その行はプログラムの中にないので、
// tests/cpp-compile-errors/ では比べられない。エンジンは sort・reverse を呼んだ行で、g++ の最初のエラーと同じ文面で止める
test('ADR-025：const の vector・配列を sort・reverse すると止める（g++ はライブラリの中で止める）', () => {
  const cases = [
    ['    const vector<int> v = {3, 1, 2};\n    sort(v.begin(), v.end());', "assignment of read-only location '__first.__gnu_cxx::__normal_iterator<const int*, std::vector<int> >::operator*()'", 'sort('],
    ['    const int a[3] = {3, 1, 2};\n    sort(a, a + 3);', "assignment of read-only location '* __first'", 'sort('],
    ['    const vector<int> v = {3, 1, 2};\n    reverse(v.begin(), v.end());', "no matching function for call to 'swap(const int&, const int&)'", 'reverse('],
  ];
  for (const [body, gcc, mark] of cases) {
    const src = prog(body, '#include <vector>\n#include <algorithm>');
    let e = null;
    try { runC(src, { lang: 'cpp' }); } catch (x) { e = x; }
    assert.equal(e?.name, 'CompileError', e?.message);
    assert.match(e.message, /は const なので、(sort|reverse) で要素を並べ替えることはできません/);
    assert.equal(e.gcc, gcc);
    assert.equal(e.loc.line, src.split('\n').findIndex(l => l.includes(mark)) + 1);
  }
});

// int get() と int get() const の多重定義（ADR-025）：g++ は通すが、const のオブジェクトに const の方を選ぶことはまだしない
test('ADR-025：const の有無だけが違うメンバー関数の多重定義は「まだ対応していません」', () => {
  const src = prog('    const Box b;\n    cout << b.get() << endl;', 'class Box {\npublic:\n    int get() {\n        return 1;\n    }\n    int get() const {\n        return 2;\n    }\n};');
  const e = unsupported(src);
  assert.match(e.message, /const の有無だけが違うメンバー関数の多重定義（Box::get） はまだ対応していません/);
  assert.match(e.gcc, /not supported yet/);
});

// 関数を渡すアルゴリズム（ADR-045）：関数へのポインタを渡せる。合わない関数・関数でない値・範囲の誤りは日本語の説明で止める
test('ADR-045：関数へのポインタを count_if に渡せる。合わない関数へのポインタ・関数でない値・範囲の誤りは止める', () => {
  const v = (body, pre = '') => `#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
  const isEven = 'bool isEven(int x) {\n    return x % 2 == 0;\n}';
  const out = runC(v('    vector<int> a = {1, 2, 4};\n    bool (*fp)(int) = isEven;\n    cout << count_if(a.begin(), a.end(), fp) << endl;', isEven), { lang: 'cpp' });
  assert.equal(Buffer.from(out.stdout).toString(), '2\n');   // g++ と同じ
  const err = (src) => { try { runC(src, { lang: 'cpp' }); } catch (e) { return e; } assert.fail('止まらなかった'); };
  const e1 = err(v('    vector<int> a = {1};\n    bool (*fp)(int, int) = nullptr;\n    cout << count_if(a.begin(), a.end(), fp) << endl;'));
  assert.equal(e1.gcc, 'too few arguments to function');   // g++ と同じ（ライブラリの中の呼び出しの誤り）
  // 引数の型が合わない関数へのポインタ：日本語の説明で止める（英語の文面は g++ と違う。ADR-045 決定 9）
  const e4 = err(v('    vector<int> a = {1};\n    bool (*fp)(int *) = nullptr;\n    cout << count_if(a.begin(), a.end(), fp) << endl;'));
  assert.match(e4.message, /count_if に渡す関数は、int を受け取る関数にします/);
  const e2 = err(v('    vector<int> a = {1};\n    cout << count_if(a.begin(), a.end(), 3) << endl;'));
  assert.match(e2.message, /count_if に渡す関数は、int を受け取る関数にします/);
  const e3 = err(v('    vector<int> a = {1};\n    cout << count_if(a.begin(), 5, [](int x) { return x > 0; }) << endl;'));
  assert.match(e3.message, /count_if の範囲は、同じ vector・文字列の 2 つのイテレーターか/);
});

// ADR-046 決定 10：前は誤りと言っていた、string・vector を指すポインタのメソッド（p->size()）と new string("ab")。g++ と同じ出力
test('ADR-046：string・vector を指すポインタの p->size()・new string("ab") は g++ と同じに動く', () => {
  const src = '#include <iostream>\n#include <string>\n#include <vector>\nusing namespace std;\nint main() {\n    string s = "ab";\n    string *p = &s;\n    vector<int> v = {1, 2, 3};\n    vector<int> *q = &v;\n    q->push_back(4);\n    string *n = new string("xyz");\n    cout << p->size() << " " << q->size() << " " << *n << " " << n->size() << endl;\n    delete n;\n    return 0;\n}\n';
  const g = runGpp(src);
  assert.equal(g.compileError, null);
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), Buffer.from(g.stdout).toString());
});

// ADR-046 決定 2：数・ポインタの move(x) は写すだけ（x はそのまま）。g++ と同じ出力
test('ADR-046：数・ポインタの move(x) は写すだけで、元の値は変わらない（g++ と同じ）', () => {
  const src = '#include <iostream>\n#include <utility>\nusing namespace std;\nint main() {\n    int a = 5;\n    int b = move(a);\n    int *p = &a;\n    int *q = move(p);\n    cout << a << " " << b << " " << (p == q) << endl;\n    return 0;\n}\n';
  const g = runGpp(src);
  assert.equal(g.compileError, null);
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), Buffer.from(g.stdout).toString());
});

// ADR-047 決定 3：引数のないコンストラクタのないクラスの vector<C> v(n)・v.resize(n) は、g++ と同じく誤り
test('ADR-047：引数のないコンストラクタがないクラスの vector<C> v(2)・v.resize(2) は g++ と同じ誤り', () => {
  const pre = '#include <vector>\nusing namespace std;\nstruct C {\n    int id;\n    C(int i) : id(i) {}\n    ~C() {}\n};\n';
  for (const body of ['    vector<C> v(2);\n', '    vector<C> v;\n    v.resize(2);\n']) {
    const src = `${pre}int main() {\n${body}    return 0;\n}\n`;
    let err = null;
    try { runC(src, { lang: 'cpp' }); } catch (e) { err = e; }
    assert.equal(err?.gcc, "no matching function for call to 'C::C()'");
    assert.match(runGpp(src).compileError, /no matching function for call to .C::C\(\)./);
  }
});

// ADR-047 決定 2：基底クラスがデストラクタを書いていると、派生クラスの移す代入でも基底の部分は写す代入（余った要素を壊す）
test('ADR-047：デストラクタを書いた基底クラスの vector のフィールドは、移す代入でも写す代入になる（g++ と同じ出力）', () => {
  const src = '#include <iostream>\n#include <vector>\nusing namespace std;\nstruct Item {\n    int id;\n    Item(int i) : id(i) {}\n    ~Item() { cout << "free " << id << endl; }\n};\nstruct Base {\n    vector<Item> items;\n    ~Base() { cout << "~Base" << endl; }\n};\nstruct Box : Base {\n    int n = 0;\n};\nBox make() {\n    Box b;\n    b.items.reserve(1);\n    b.items.emplace_back(9);\n    return b;\n}\nint main() {\n    Box a;\n    a.items.reserve(2);\n    a.items.emplace_back(1);\n    a.items.emplace_back(2);\n    a = make();\n    cout << "end" << endl;\n    return 0;\n}\n';
  const g = runGpp(src);
  assert.equal(g.compileError, null);
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), Buffer.from(g.stdout).toString());
});
