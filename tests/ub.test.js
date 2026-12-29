/**
 * ub.test.js — 未定義動作を、まねずに見つけて止めることを確かめる（CLAUDE.md「未定義動作」）
 *
 * 本物の処理系では結果が決まらないので、gcc とは比べない。止まった種類（kind）・行・それまでの出力を確かめる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC, CDebugger } from '../src/engine/c-debugger.js';

/** main の本体だけを書く */
const prog = (body, pre = '') => `#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n${pre}\nint main(void) {\n${body}\n    return 0;\n}\n`;

/** 可変長引数の関数 f（本体は 7 行目から）を main から f(call) と呼ぶ（ADR-031） */
const vaProg = (fnBody, call, ret = 'int') => prog(`    f(${call});`, `#include <stdarg.h>\n${ret} f(int n, ...) {\n    va_list ap;\n${fnBody}\n}`);

function ub(src) {
  try {
    runC(src);
  } catch (e) {
    return { kind: e.cause?.kind, line: e.cause?.loc?.line, message: e.message, out: Buffer.from(e.stdout ?? []).toString() };
  }
  assert.fail('未定義動作で止まらなかった');
}

const cases = [
  ['配列の範囲の外に書く', prog('    int a[3];\n    for (int i = 0; i <= 3; i++) a[i] = i;'), 'out-of-bounds', 7],
  ['配列の範囲の外を読む', prog('    int a[3] = {1, 2, 3};\n    printf("%d\\n", a[3]);'), 'out-of-bounds', 7],
  ['malloc の範囲の外', prog('    int *p = malloc(sizeof(int) * 2);\n    p[2] = 1;'), 'out-of-bounds', 7],
  ['解放後の使用', prog('    int *p = malloc(sizeof(int));\n    *p = 1;\n    free(p);\n    printf("%d\\n", *p);'), 'use-after-free', 9],
  ['二重解放', prog('    int *p = malloc(sizeof(int));\n    free(p);\n    free(p);'), 'double-free', 8],
  ['malloc していないものの free', prog('    int x = 1;\n    free(&x);'), 'bad-free', 7],
  ['未初期化の変数の読み出し', prog('    int x;\n    printf("%d\\n", x + 1);'), 'uninit', 7],
  ['未初期化の配列の要素', prog('    int a[3];\n    a[0] = 1;\n    int s = a[0] + a[1];'), 'uninit', 8],
  ['ヌルポインタの参照', prog('    int *p = NULL;\n    *p = 3;'), 'null', 7],
  ['構造体のヌルポインタの ->', prog('    struct P *p = NULL;\n    p->x = 1;', 'struct P { int x; };'), 'null', 7],
  ['関数が終わった後のローカル変数', prog('    int *p = f();\n    printf("%d\\n", *p);', 'int *f(void) { int x = 5; return &x; }'), 'dangling', 7],
  ['int のあふれ', prog('    int x = 2147483647;\n    x = x + 1;'), 'overflow', 7],
  ['0 での割り算', prog('    int a = 1, b = 0;\n    printf("%d\\n", a / b);'), 'div-zero', 7],
  ['文字列リテラルの書き換え', prog('    char *s = "abc";\n    s[0] = \'x\';'), 'other', 7],
  ['\\0 のない文字列', prog('    char s[3] = {\'a\', \'b\', \'c\'};\n    printf("%s\\n", s);'), 'out-of-bounds', 7],
  // 台帳 XR-070：%.*s・%.2s は精度の数までしか読まないが、精度が配列より長ければ範囲の外。strncmp も同じ
  ['精度が配列より長い %.*s', prog('    char s[2] = {\'a\', \'b\'};\n    printf("%.*s\\n", 3, s);'), 'out-of-bounds', 7],
  ['精度が配列より長い %.3s', prog('    char s[2] = {\'a\', \'b\'};\n    printf("%.3s\\n", s);'), 'out-of-bounds', 7],
  ['精度の中に、値を入れていない文字がある %.2s', prog('    char s[3];\n    s[0] = \'a\';\n    printf("%.2s\\n", s);'), 'uninit', 8],
  ['数が配列より長い strncmp', prog('    char s[3] = {\'a\', \'b\', \'c\'};\n    printf("%d\\n", strncmp(s, "abcd", 4));'), 'out-of-bounds', 7],
  ['無限の再帰', prog('    f(1);', 'int f(int n) { return f(n + 1); }'), 'stack-overflow', null],
  ['memset で配列の範囲の外まで書く', prog('    int a[3];\n    memset(a, 0, 4 * sizeof(int));'), 'out-of-bounds', 7],
  ['memcpy で読む側の範囲の外', prog('    int a[2] = {1, 2};\n    int b[4];\n    memcpy(b, a, sizeof(b));'), 'out-of-bounds', 8],
  // 関数へのポインタ（Phase 6a。ADR-010）
  ['NULL の関数へのポインタの呼び出し', prog('    int (*f)(int) = NULL;\n    f(1);'), 'null', 7],
  ['値を入れていない関数へのポインタの呼び出し', prog('    int (*f)(int);\n    f(1);'), 'uninit', 7],
  ['qsort で配列の範囲の外まで並べ替える', prog('    int a[3] = {3, 1, 2};\n    qsort(a, 4, sizeof(int), cmp);', 'int cmp(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }'), 'out-of-bounds', 7],
  ['bsearch で配列の範囲の外を探す', prog('    int a[3] = {1, 2, 3};\n    int k = 9;\n    bsearch(&k, a, 5, sizeof(int), cmp);', 'int cmp(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }'), 'out-of-bounds', 8],
  ['memcpy の写す元と先が重なる', prog('    int a[4] = {1, 2, 3, 4};\n    memcpy(a + 1, a, 3 * sizeof(int));'), 'other', 7],
  ['NULL に memset', prog('    int *p = NULL;\n    memset(p, 0, sizeof(int));'), 'null', 7],
  ['free したあとに memset', prog('    int *p = malloc(sizeof(int));\n    free(p);\n    memset(p, 0, sizeof(int));'), 'use-after-free', 8],
  ['memcpy で値のない配列を読んで写し、写した先を使う', prog('    int a[2];\n    int b[2];\n    memcpy(b, a, sizeof(a));\n    printf("%d\\n", b[0]);'), 'uninit', 9],
  ['sprintf で配列に入りきらない', prog('    char s[4];\n    sprintf(s, "%d", 12345);'), 'out-of-bounds', 7],
  ['シフトの幅が大きすぎる', prog('    int s = 40;\n    int x = 1 << s;'), 'overflow', 7],
  ['負の数の左シフト', prog('    int x = -1;\n    x = x << 1;'), 'overflow', 7],
  ['int に入らない左シフト', prog('    int x = 1 << 31;'), 'overflow', 6],
  ['long の符号の反転のあふれ', prog('    long x = -9223372036854775807L - 1;\n    x = -x;'), 'overflow', 7],
  ['int に入らない小数の変換', prog('    double d = 1e20;\n    int x = (int)d;'), 'overflow', 7],
  ['ヌルポインタに数を足す', prog('    int *p = NULL;\n    p = p + 1;'), 'null', 7],
  ['値を入れていないポインタの参照', prog('    int *p;\n    *p = 1;'), 'uninit', 7],
  ['値を入れていない文字の入った文字列', prog('    char s[4];\n    s[0] = \'a\';\n    printf("%s\\n", s);'), 'uninit', 8],
  ['ブロックが終わった配列', prog('    int *p;\n    {\n        int a[2] = {1, 2};\n        p = a;\n    }\n    printf("%d\\n", *p);'), 'dangling', 11],
  ['値を返さずに終わった関数の値を使う', prog('    int x = f(1);', 'int f(int n) {\n    if (n > 5) return 1;\n}'), 'missing-return', 6],
  // 可変長引数（ADR-031）：f の本体は 7 行目から
  ['va_arg で渡された数より多く読む', vaProg('    va_start(ap, n);\n    int s = va_arg(ap, int) + va_arg(ap, int);\n    va_end(ap);\n    return s;', '1, 5'), 'out-of-bounds', 8],
  ['int を va_arg で long として読む', vaProg('    va_start(ap, n);\n    long x = va_arg(ap, long);\n    va_end(ap);\n    return (int)x;', '1, 5'), 'other', 8],
  ['double を va_arg で int として読む', vaProg('    va_start(ap, n);\n    int x = va_arg(ap, int);\n    va_end(ap);\n    return x;', '1, 2.5'), 'other', 8],
  ['負の int を va_arg で unsigned として読む', vaProg('    va_start(ap, n);\n    unsigned x = va_arg(ap, unsigned);\n    va_end(ap);\n    return (int)x;', '1, -1'), 'other', 8],
  ['int を va_arg で unsigned char として読む', vaProg('    va_start(ap, n);\n    unsigned char c = va_arg(ap, unsigned char);\n    va_end(ap);\n    return c;', '1, 65'), 'other', 8],
  ['va_end をせずに return する', vaProg('    va_start(ap, n);\n    return va_arg(ap, int);', '1, 5'), 'other', 8],
  ['va_end をせずに関数の終わりまで来る', vaProg('    va_start(ap, n);', '1, 5', 'void'), 'other', 8],
  ['va_start の前に va_arg', vaProg('    return va_arg(ap, int);', '1, 5'), 'uninit', 7],
  ['va_end の後に va_arg', vaProg('    va_start(ap, n);\n    va_end(ap);\n    return va_arg(ap, int);', '1, 5'), 'uninit', 9],
  ['va_start をせずに va_end', vaProg('    va_end(ap);\n    return 0;', '1'), 'uninit', 7],
  ['va_end をせずに 2 度目の va_start', vaProg('    va_start(ap, n);\n    va_start(ap, n);\n    va_end(ap);\n    return 0;', '1'), 'other', 8],
  ['始めていない va_list を va_copy で写す', vaProg('    va_list bp;\n    va_copy(bp, ap);\n    va_end(bp);\n    return 0;', '1'), 'uninit', 8],
  ['始めたままの va_list に va_copy で写す', vaProg('    va_list bp;\n    va_start(ap, n);\n    va_start(bp, n);\n    va_copy(bp, ap);\n    va_end(ap);\n    va_end(bp);\n    return 0;', '1'), 'other', 10],
];

// C++（ADR-009 の追記 5a）：new と delete の組・二重の delete・delete したあとの使用・参照の先
const cpp = (body, pre = '') => `#include <iostream>\n#include <cstdlib>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;
const cppCases = [
  ['new[] を delete で解放', cpp('    int *a = new int[3];\n    delete a;'), 'bad-free', 7],
  ['new を delete[] で解放', cpp('    int *p = new int(1);\n    delete[] p;'), 'bad-free', 7],
  ['malloc を delete で解放', cpp('    int *p = (int *)malloc(sizeof(int));\n    delete p;'), 'bad-free', 7],
  ['new を free で解放', cpp('    int *p = new int(1);\n    free(p);'), 'bad-free', 7],
  ['二重の delete', cpp('    int *p = new int(1);\n    delete p;\n    delete p;'), 'double-free', 8],
  ['delete したあとの使用', cpp('    int *p = new int(1);\n    delete p;\n    cout << *p << endl;'), 'use-after-free', 8],
  // 継承・仮想関数（Phase 7。ADR-011）
  ['仮想デストラクタのない基底クラスへのポインタで、派生クラスのオブジェクトを delete', cpp('    B *p = new D();\n    delete p;', 'class B {\npublic:\n    virtual void f() {}\n    ~B() {}\n};\nclass D : public B {\npublic:\n    ~D() {}\n};'), 'other', 15],
  ['作っている途中のオブジェクトで純粋仮想関数を呼ぶ', cpp('    D d;', 'class B {\npublic:\n    B() {\n        init();\n    }\n    void init() {\n        f();\n    }\n    virtual void f() = 0;\n};\nclass D : public B {\npublic:\n    void f() override {}\n};'), 'other', 10],
  // 台帳 XR-070：範囲 for の参照は、代入するだけなら止めない。参照の先を読めば止める。写す（auto c）なら、その場で読むので止める
  ['範囲 for の参照の先（値を入れていない要素）を読む', cpp('    int a[2];\n    for (auto &c : a) {\n        cout << c << endl;\n    }'), 'uninit', 8],
  ['範囲 for の参照の先（値を入れていない要素）に += する', cpp('    int a[2];\n    for (auto &c : a) {\n        c += 1;\n    }'), 'uninit', 8],
  ['範囲 for の const の参照の先（値を入れていない要素）を読む', cpp('    int a[2];\n    int s = 0;\n    for (const auto &c : a) {\n        s += c;\n    }'), 'uninit', 9],
  ['範囲 for で、値を入れていない要素を写す', cpp('    int a[2];\n    int s = 0;\n    for (auto c : a) {\n        s = 1;\n    }'), 'uninit', 8],
  ['new[] の範囲の外', cpp('    int *a = new int[2];\n    a[2] = 1;\n    delete[] a;'), 'out-of-bounds', 7],
  ['new T[n] の値を入れていない要素', cpp('    int *a = new int[2];\n    cout << a[1] << endl;\n    delete[] a;'), 'uninit', 7],
  ['文字列の範囲の外', cpp('    std::string s = "abc";\n    s[5] = \'x\';'), 'out-of-bounds', 7],
  ['文字列の at の範囲の外（std::out_of_range を捕まえない）', cpp('    std::string s = "abc";\n    cout << s.at(3) << endl;'), 'uncaught', 7],
  ['vector の範囲の外', cpp('    vector<int> v = {1, 2};\n    v[2] = 3;', '#include <vector>'), 'out-of-bounds', 7],
  ['空の vector の pop_back', cpp('    vector<int> v;\n    v.pop_back();', '#include <vector>'), 'out-of-bounds', 7],
  // queue・stack・priority_queue（ADR-034）：空のときの pop・front・back・top
  ['空の queue の pop（ADR-034）', cpp('    queue<int> q;\n    q.pop();', '#include <queue>'), 'out-of-bounds', 7],
  ['空の queue の front（ADR-034）', cpp('    queue<int> q;\n    cout << q.front() << endl;', '#include <queue>'), 'out-of-bounds', 7],
  ['空の queue の back（ADR-034）', cpp('    queue<int> q;\n    q.back() = 1;', '#include <queue>'), 'out-of-bounds', 7],
  ['空の stack の pop（ADR-034）', cpp('    stack<int> s;\n    s.pop();', '#include <stack>'), 'out-of-bounds', 7],
  ['空の stack の top（ADR-034）', cpp('    stack<int> s;\n    cout << s.top() << endl;', '#include <stack>'), 'out-of-bounds', 7],
  ['空の priority_queue の pop（ADR-034）', cpp('    priority_queue<int> pq;\n    pq.pop();', '#include <queue>'), 'out-of-bounds', 7],
  ['空の priority_queue の top（ADR-034）', cpp('    priority_queue<int> pq;\n    cout << pq.top() << endl;', '#include <queue>'), 'out-of-bounds', 7],
  ['値を入れていない変数を queue に push（ADR-034）', cpp('    queue<int> q;\n    int x;\n    q.push(x);', '#include <queue>'), 'uninit', 8],
  ['捕まえられなかった例外（vector の at）', cpp('    vector<int> v;\n    cout << v.at(0) << endl;', '#include <vector>'), 'uncaught', 7],
  ['捕まえられなかった throw', cpp('    throw 3;'), 'uncaught', 6],
  ['new で確保していないものの delete', cpp('    int x = 1;\n    delete &x;'), 'bad-free', 7],
  ['終わった関数の変数への参照', cpp('    int *p = f();\n    int &r = *p;\n    cout << r << endl;', 'int *f() {\n    int x = 5;\n    return &x;\n}'), 'dangling', 10],
  // イテレーター（ADR-038）：end() の参照・範囲の外・使えなくなったイテレーター・別々のコンテナ
  ['end() のイテレーターの参照（ADR-038）', cpp('    vector<int> v = {1, 2};\n    auto it = v.end();\n    cout << *it << endl;', '#include <vector>'), 'out-of-bounds', 8, /end\(\) の位置のイテレーター/],
  ['end() のイテレーターを進める（ADR-038）', cpp('    vector<int> v = {1};\n    auto it = v.end();\n    ++it;', '#include <vector>'), 'out-of-bounds', 8],
  ['begin() のイテレーターを戻す（ADR-038）', cpp('    vector<int> v = {1};\n    auto it = v.begin();\n    --it;', '#include <vector>'), 'out-of-bounds', 8],
  ['範囲の外へ動かす（ADR-038）', cpp('    vector<int> v = {1, 2};\n    auto it = v.begin() + 5;', '#include <vector>'), 'out-of-bounds', 7],
  ['push_back で領域を取り直したあとのイテレーター（ADR-038）', cpp('    vector<int> v = {1};\n    auto it = v.begin();\n    v.push_back(2);\n    cout << *it << endl;', '#include <vector>'), 'dangling', 9],
  ['erase で消した位置より後のイテレーター（ADR-038）', cpp('    vector<int> v = {1, 2, 3};\n    auto it = v.begin() + 2;\n    v.erase(v.begin());\n    cout << *it << endl;', '#include <vector>'), 'dangling', 9],
  ['erase したイテレーターをそのまま進める（ADR-038）', cpp('    vector<int> v = {1, 2, 3};\n    for (auto it = v.begin(); it != v.end(); ++it) {\n        if (*it == 2) v.erase(it);\n    }', '#include <vector>'), 'dangling', 7],
  ['値を入れていないイテレーター（ADR-038）', cpp('    vector<int>::iterator it;\n    cout << *it << endl;', '#include <vector>'), 'uninit', 7],
  ['別々の vector のイテレーターを比べる（ADR-038）', cpp('    vector<int> a = {1}, b = {1};\n    if (a.begin() != b.end()) cout << 1 << endl;', '#include <vector>'), 'pointer', 7],
  ['find が見つけなかったときの end() の参照（ADR-038）', cpp('    vector<int> v = {1, 2};\n    cout << *find(v.begin(), v.end(), 9) << endl;', '#include <vector>\n#include <algorithm>'), 'out-of-bounds', 8],
  ['並んでいない範囲の lower_bound（ADR-038）', cpp('    vector<int> v = {3, 1, 2};\n    auto it = lower_bound(v.begin(), v.end(), 2);', '#include <vector>\n#include <algorithm>'), 'other', 8],
  ['set の end() の参照（ADR-038）', cpp('    set<int> s = {1};\n    cout << *s.find(5) << endl;', '#include <set>'), 'out-of-bounds', 7],
  ['set の erase で消した要素のイテレーター（ADR-038）', cpp('    set<int> s = {1, 2};\n    auto it = s.begin();\n    s.erase(it);\n    cout << *it << endl;', '#include <set>'), 'dangling', 9],
  ['map の end() の -> （ADR-038）', cpp('    map<int, int> m;\n    cout << m.begin()->first << endl;', '#include <map>'), 'out-of-bounds', 7],
  ['map の erase(end())（ADR-038）', cpp('    map<int, int> m = {{1, 2}};\n    m.erase(m.end());', '#include <map>'), 'out-of-bounds', 7],
  ['vector の erase(end())（ADR-038）', cpp('    vector<int> v = {1};\n    v.erase(v.end());', '#include <vector>'), 'out-of-bounds', 7],
  ['始めと終わりが逆の erase の範囲（ADR-038）', cpp('    vector<int> v = {1, 2, 3};\n    v.erase(v.begin() + 2, v.begin());', '#include <vector>'), 'out-of-bounds', 7],
  ['ほかの set のイテレーターで erase（ADR-038）', cpp('    set<int> a = {1}, b = {1};\n    a.erase(b.begin());', '#include <set>'), 'pointer', 7],
  ['別々の set のイテレーターを比べる（ADR-038）', cpp('    set<int> a = {1}, b = {1};\n    if (a.begin() == b.begin()) cout << 1 << endl;', '#include <set>'), 'pointer', 7],
  ['始めと終わりが逆の find の範囲（ADR-038）', cpp('    int a[3] = {1, 2, 3};\n    find(a + 2, a, 1);', '#include <vector>\n#include <algorithm>'), 'out-of-bounds', 8],
  ['別々の配列のポインタの find の範囲（ADR-038）', cpp('    int a[2] = {1, 2}, b[2] = {3, 4};\n    find(a, b + 2, 1);', '#include <vector>\n#include <algorithm>'), 'pointer', 8],
  // unordered_map・unordered_set（ADR-040）：再ハッシュのあとのイテレーター・消した要素・end()・後ろへ動かす
  ['要素を入れてバケツが増えた（再ハッシュ）あとの unordered_set のイテレーター（ADR-040）', cpp('    unordered_set<int> s = {1, 2, 3};\n    auto it = s.find(2);\n    for (int i = 10; i < 30; i++) s.insert(i);\n    cout << *it << endl;', '#include <unordered_set>'), 'dangling', 9, /再ハッシュ/],
  ['reserve で再ハッシュしたあとの unordered_map のイテレーター（ADR-040）', cpp('    unordered_map<int, int> m = {{1, 2}};\n    auto it = m.begin();\n    m.reserve(100);\n    cout << it->second << endl;', '#include <unordered_map>'), 'dangling', 9, /再ハッシュ/],
  ['erase で消した unordered_set の要素のイテレーター（ADR-040）', cpp('    unordered_set<int> s = {1, 2};\n    auto it = s.find(2);\n    s.erase(2);\n    cout << *it << endl;', '#include <unordered_set>'), 'dangling', 9],
  ['unordered_map の find が見つけなかったときの end() の ->（ADR-040）', cpp('    unordered_map<int, int> m;\n    cout << m.find(5)->second << endl;', '#include <unordered_map>'), 'out-of-bounds', 7],
  ['別々の unordered_set のイテレーターを比べる（ADR-040）', cpp('    unordered_set<int> a = {1}, b = {1};\n    if (a.begin() == b.begin()) cout << 1 << endl;', '#include <unordered_set>'), 'pointer', 7],
  ['unordered_set のイテレーターを prev で後ろへ動かす（ADR-040）', cpp('    unordered_set<int> s = {1, 2};\n    auto it = prev(s.end());', '#include <unordered_set>\n#include <iterator>'), 'out-of-bounds', 8, /前にしか進めない/],
  // multiset（ADR-042）：同じ値が並んでも、消した要素のイテレーターだけが使えなくなる
  ['erase(it) で消した multiset の要素のイテレーター（ADR-042）', cpp('    multiset<int> s = {2, 2, 2};\n    auto it = next(s.begin());\n    s.erase(it);\n    cout << *it << endl;', '#include <set>\n#include <iterator>'), 'dangling', 10, /erase/],
  ['erase(x) で同じ値をすべて消した multiset のイテレーター（ADR-042）', cpp('    multiset<int> s = {1, 2, 2};\n    auto it = prev(s.end());\n    s.erase(2);\n    cout << *it << endl;', '#include <set>\n#include <iterator>'), 'dangling', 10, /erase/],
  // vector が領域を取り直す前に取った、要素へのポインタ・参照（ADR-050。AddressSanitizer の heap-use-after-free と同じ所）
  ['push_back のあとの参照を読む（ADR-050）', cpp('    vector<int> v = {1, 2, 3};\n    int &r = v[0];\n    v.push_back(4);\n    cout << r << endl;', '#include <vector>'), 'use-after-free', 9, /読もう.*push_back で vector の領域を取り直した/],
  ['push_back のあとの参照に書く（ADR-050）', cpp('    vector<int> v = {1, 2, 3};\n    int &r = v[0];\n    v.push_back(4);\n    r = 99;', '#include <vector>'), 'use-after-free', 9, /書き換えよう/],
  ['push_back のあとの p + 1（ADR-050）', cpp('    vector<int> v = {1, 2, 3};\n    int *p = &v[0];\n    v.push_back(4);\n    int *q = p + 1;\n    cout << *q << endl;', '#include <vector>'), 'use-after-free', 10, /push_back/],
  ['resize のあとの front の参照（ADR-050）', cpp('    vector<int> v = {1, 2, 3};\n    int &r = v.front();\n    v.resize(9);\n    cout << r << endl;', '#include <vector>'), 'use-after-free', 9, /resize/],
  ['reserve のあとの参照（ADR-050）', cpp('    vector<int> v = {1, 2, 3};\n    int &r = v[0];\n    v.reserve(9);\n    cout << r << endl;', '#include <vector>'), 'use-after-free', 9, /reserve/],
  ['引数の参照の要素を、関数の中で取り直す（ADR-050）', cpp('    f(v[0]);', '#include <vector>\nvector<int> v = {1};\nvoid f(int &x) {\n    v.push_back(2);\n    x = 5;\n}'), 'use-after-free', 8, /push_back/],
  ['構造体の要素の p->get()（ADR-050）', cpp('    vector<P> v = {{1}};\n    P *p = &v[0];\n    v.push_back({2});\n    cout << p->get() << endl;', '#include <vector>\nstruct P {\n    int x;\n    int get() { return x; }\n};'), 'use-after-free', 7, /push_back/],
  ['参照でキャプチャした要素（ADR-050）', cpp('    vector<int> v = {1};\n    int &r = v[0];\n    auto f = [&r]() { return r; };\n    v.push_back(2);\n    cout << f() << endl;', '#include <vector>'), 'use-after-free', 8, /push_back/],
  ['swap の前に取った参照は「まだ」（ADR-050）', cpp('    vector<int> v = {1}, w = {4, 5, 6};\n    int &r = v[0];\n    swap(v, w);\n    cout << r << endl;', '#include <vector>'), 'unsupported', 9, /swap の前に取った/],
  // deque（ADR-043）：要素を足すとすべてのイテレーターが、先頭・後ろを消すと消した要素のイテレーターと参照が使えなくなる
  ['push_back したあとの deque のイテレーター（ADR-043）', cpp('    deque<int> d = {1};\n    auto it = d.begin();\n    d.push_back(2);\n    cout << *it << endl;', '#include <deque>'), 'dangling', 9, /push_back/],
  ['push_front したあとの deque のイテレーター（ADR-043）', cpp('    deque<int> d = {1};\n    auto it = d.begin();\n    d.push_front(0);\n    cout << *it << endl;', '#include <deque>'), 'dangling', 9, /push_front/],
  ['途中に insert したあとの deque のイテレーター（ADR-043）', cpp('    deque<int> d = {1, 2, 3, 4};\n    auto it = d.begin();\n    d.insert(d.begin() + 2, 9);\n    cout << *it << endl;', '#include <deque>'), 'dangling', 9, /insert/],
  ['pop_front で消した要素のイテレーター（ADR-043）', cpp('    deque<int> d = {1, 2};\n    auto it = d.begin();\n    d.pop_front();\n    cout << *it << endl;', '#include <deque>'), 'dangling', 9, /pop_front/],
  ['pop_back のあとの end()（ADR-043）', cpp('    deque<int> d = {1, 2};\n    auto e = d.end();\n    d.pop_back();\n    if (d.begin() != e) cout << 1 << endl;', '#include <deque>'), 'dangling', 9, /pop_back/],
  ['pop_front で消した要素を指す参照（ADR-043）', cpp('    deque<int> d = {1, 2};\n    int &r = d.front();\n    d.pop_front();\n    cout << r << endl;', '#include <deque>'), 'out-of-bounds', 9, /deque の範囲の外/],
  ['空の deque の pop_front（ADR-043）', cpp('    deque<int> d;\n    d.pop_front();', '#include <deque>'), 'out-of-bounds', 7, /空の deque/],
  // map の pair・構造体のキー（ADR-044）：比べ方の中の未初期化の値・消した要素のイテレーター
  ['map のキーの比べ方（operator<）で、値を入れていないメンバーを読む（ADR-044）', cpp('    map<P, int> m;\n    m[{1, 2}] = 1;\n    P q;\n    q.x = 1;\n    m[q] = 2;', '#include <map>\nstruct P {\n    int x;\n    int y;\n    bool operator<(const P &o) const {\n        return y < o.y;\n    }\n};'), 'uninit', 9],
  ['構造体のキーの map の find が見つけなかったときの end() の ->（ADR-044）', cpp('    map<P, int> m;\n    m[{1}] = 2;\n    m[{9}] = 3;\n    cout << m.find({5})->second << endl;', '#include <map>\nstruct P {\n    int x;\n    bool operator<(const P &o) const {\n        return x < o.x;\n    }\n};'), 'out-of-bounds', 15],
  ['erase(キー) で消した pair のキーの要素のイテレーター（ADR-044）', cpp('    map<pair<int, int>, int> m;\n    m[{1, 2}] = 1;\n    auto it = m.find({1, 2});\n    m.erase({1, 2});\n    cout << it->second << endl;', '#include <map>'), 'dangling', 10, /erase/],
  // 関数を渡すアルゴリズム・<numeric>（ADR-045）
  ['transform の書き込む先の vector が短い（ADR-045）', cpp('    vector<int> a = {1, 2, 3}, b(2);\n    transform(a.begin(), a.end(), b.begin(), [](int x) { return x; });', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'out-of-bounds', 10, /vector の範囲の外/],
  ['copy の書き込む先が読む範囲の中（ADR-045）', cpp('    vector<int> a = {1, 2, 3, 4};\n    copy(a.begin(), a.begin() + 3, a.begin() + 1);', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'other', 10, /copy_backward/],
  ['accumulate の int の足し算があふれる（ADR-045）', cpp('    vector<int> a = {INT_MAX, 1};\n    int s = accumulate(a.begin(), a.end(), 0);', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'overflow', 10],
  ['iota で増やす値があふれる（ADR-045）', cpp('    vector<int> v(3);\n    iota(v.begin(), v.end(), INT_MAX - 1);', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'overflow', 10],
  ['lcm の結果が int に入らない（ADR-045）', cpp('    int x = lcm(INT_MAX, INT_MAX - 1);', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'overflow', 9, /lcm の結果/],
  ['gcd の引数 INT_MIN の絶対値が int に入らない（ADR-045）', cpp('    int x = gcd(INT_MIN, 2);', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'overflow', 9, /絶対値/],
  ['find_if に値を入れていない配列を渡す（ADR-045）', cpp('    int a[3];\n    auto p = find_if(a, a + 3, [](int x) { return x > 0; });', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'uninit', 10],
  ['見つからなかった find_if の end() の *（ADR-045）', cpp('    vector<int> v = {1};\n    cout << *find_if(v.begin(), v.end(), [](int x) { return x > 5; }) << endl;', '#include <vector>\n#include <algorithm>\n#include <numeric>\n#include <climits>'), 'out-of-bounds', 10, /end\(\)/],
  // スマートポインタ（ADR-046）
  ['空の unique_ptr の *（ADR-046）', cpp('    unique_ptr<int> p;\n    cout << *p << endl;', '#include <memory>'), 'null', 7],
  ['空の unique_ptr の ->（ADR-046）', cpp('    unique_ptr<P> p;\n    p->x = 1;', '#include <memory>\nstruct P { int x; };'), 'null', 8],
  ['move したあとの unique_ptr の参照（ADR-046）', cpp('    auto p = make_unique<int>(1);\n    auto q = move(p);\n    cout << *p << endl;', '#include <memory>'), 'null', 8],
  ['同じポインタを 2 つの unique_ptr に持たせる（ADR-046）', cpp('    int *r = new int(1);\n    unique_ptr<int> a(r);\n    unique_ptr<int> b(r);', '#include <memory>'), 'double-free', 8, /もう 1 つの unique_ptr に持たせました/],
  ['unique_ptr が持つ領域を delete（ADR-046）', cpp('    auto p = make_unique<int>(1);\n    delete p.get();', '#include <memory>'), 'double-free', 7, /unique_ptr が持っている領域を delete しました/],
  ['変数を指すポインタを unique_ptr に持たせる（ADR-046）', cpp('    int x = 1;\n    unique_ptr<int> p(&x);', '#include <memory>'), 'bad-free', 7],
  ['new[] の領域を unique_ptr に持たせる（ADR-046）', cpp('    unique_ptr<int> p(new int[3]);', '#include <memory>'), 'bad-free', 6],
  ['unique_ptr が解放したあとの get() の使用（ADR-046）', cpp('    int *r;\n    {\n        auto p = make_unique<int>(4);\n        r = p.get();\n    }\n    cout << *r << endl;', '#include <memory>'), 'use-after-free', 11, /unique_ptr が解放した領域を読もう/],
  ['仮想デストラクタのない基底クラスの unique_ptr で派生クラスを解放（ADR-046）', cpp('    unique_ptr<B> p = make_unique<D>();', '#include <memory>\nstruct B {\n    virtual void f() {}\n    ~B() {}\n};\nstruct D : B {\n    ~D() {}\n};'), 'other', 13, /virtual ~B\(\) と書きます/],
];
for (const [name, src, kind, line, message] of cppCases) {
  test(`未定義動作を見つける（C++）：${name}`, () => {
    let r;
    try { runC(src, { lang: 'cpp' }); } catch (e) { r = { kind: e.cause?.kind, line: e.cause?.loc?.line, message: e.message }; }
    assert.ok(r, '未定義動作で止まらなかった');
    assert.equal(r.kind, kind, r.message);
    assert.equal(r.line, line, r.message);
    if (message) assert.match(r.message, message);
  });
}

test('C++ の解放し忘れ：new で確保した領域は delete で、と知らせる（ADR-009 の追記 5a）', () => {
  const r = runC(cpp('    int *p = new int(3);\n    int *a = new int[4];\n    cout << *p << endl;'), { lang: 'cpp', noticeLang: 'ja' });
  const last = r.consoleLogs.at(-1).text;
  assert.match(last, /delete していない領域が 2 つ/);
  assert.match(last, /6 行目の new で確保した int \[1\]/);
  assert.match(last, /7 行目の new\[\] で確保した int \[4\]/);
});

for (const [name, src, kind, line] of cases) {
  test(`未定義動作を見つける：${name}`, () => {
    const r = ub(src);
    assert.equal(r.kind, kind, r.message);
    if (line) assert.equal(r.line, line, r.message);
    assert.match(r.message, /^実行時エラー/);
  });
}

test('未定義動作の直前までの出力とトレースが残る', () => {
  const src = prog('    printf("before\\n");\n    int a[2] = {0};\n    a[5] = 1;');
  const r = ub(src);
  assert.equal(r.out, 'before\n');
  try { new CDebugger(src); } catch (e) {
    assert.ok(e.partialTrace.length > 0);
    assert.equal(e.partialConsoleLogs.length, 1);
  }
});

test('解放し忘れ（プログラムの終わりに知らせる）', () => {
  const r = runC(prog('    int *p = malloc(sizeof(int) * 4);\n    p[0] = 1;'));
  assert.deepEqual(r.leaks.map(l => l.bytes), [16]);
});

test('ポインタと整数の変換は、まだ対応していない（実行時に説明して止まる）', () => {
  const r = ub(prog('    int x = 1;\n    long a = (long)&x;'));
  assert.match(r.message, /ポインタを整数に変換/);
});

test('型の違うポインタを通した読み書きは、まだ対応していない（説明して止まる）', () => {
  const r = ub(prog('    int x = 1;\n    char *c = (char *)&x;\n    printf("%d\\n", *c);'));
  assert.equal(r.kind, 'unsupported');
  assert.match(r.message, /int の場所を、char として読もう/);
});

test('変数を指すポインタの範囲の外', () => {
  const r = ub(prog('    int x = 1;\n    int *p = &x;\n    printf("%d\\n", p[1]);'));
  assert.equal(r.kind, 'out-of-bounds');
});

test('整数をポインタに変換することは、まだ対応していない', () => {
  const r = ub(prog('    int *p = (int *)1234;'));
  assert.match(r.message, /整数をポインタに変換/);
});

test('自分の初期化子の中の自分（int x = x;）は、値がない', () => {
  const r = ub(prog('    int x = x + 1;'));
  assert.equal(r.kind, 'uninit');
});

// memset・memcpy の、まだ対応していない形（ADR-002 の Phase 2 の追記）
for (const [name, body, re] of [
  ['int の途中までの memset', '    int a[2];\n    memset(a, 0, 6);', /int の値の途中で切れています/],
  ['ポインタに 0 以外のバイトの memset', '    int *ps[2];\n    memset(ps, 1, sizeof(ps));', /int \* の場所に 0 以外のバイト（1）/],
  ['型の違う配列どうしの memcpy', '    int a[2] = {1, 2};\n    float f[2];\n    memcpy(f, a, sizeof(a));', /型の違う場所どうしを写すこと/],
]) {
  test(`まだ対応していない：${name}`, () => {
    const r = ub(prog(body));
    assert.equal(r.kind, 'unsupported');
    assert.match(r.message, re);
    assert.match(r.message, /まだ対応していません/);
  });
}

test('捕まえられなかった例外：g++ と同じ terminate の文面（ADR-009 の追記 5c）', () => {
  let err;
  try { runC(cpp('    throw runtime_error("boom");', '#include <stdexcept>'), { lang: 'cpp' }); } catch (e) { err = e; }
  assert.equal(err.cause.english, "terminate called after throwing an instance of 'std::runtime_error'\n  what():  boom");
  assert.match(err.message, /例外（std::runtime_error）が投げられましたが、どの catch でも捕まえられませんでした（what\(\): boom）/);
});

test('ADR-042：multiset で 1 つを erase(it) しても、同じ値のほかの要素のイテレーターは使える（本物と同じ）', () => {
  const src = cpp('    multiset<int> s = {2, 2, 2};\n    auto it = s.begin();\n    auto jt = next(it);\n    s.erase(it);\n    cout << *jt << " " << distance(s.begin(), jt) << endl;', '#include <set>\n#include <iterator>');
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), '2 0\n');
});

test('ADR-042：multiset の insert が返すイテレーターは、同じ値の後ろに入れた要素を指す（g++ と同じ 2）', () => {
  const src = cpp('    multiset<int> s = {2, 2};\n    auto it = s.insert(2);\n    cout << distance(s.begin(), it) << endl;', '#include <set>\n#include <iterator>');
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), '2\n');
});

test('ADR-043：deque の pop_front・erase(begin()) のあと、ほかの要素のイテレーターは使える（本物と同じ）', () => {
  const src = cpp('    deque<int> d = {1, 2, 3, 4};\n    auto it = d.begin() + 2;\n    d.pop_front();\n    cout << *it << " " << (it - d.begin()) << endl;\n    d.erase(d.begin());\n    cout << *it << " " << (it - d.begin()) << endl;', '#include <deque>');
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), '3 1\n3 0\n');
});

test('ADR-043：deque の push_front・push_back のあとも、要素を指す参照・ポインタは同じ要素を指す（本物と同じ）', () => {
  const src = cpp('    deque<int> d = {1, 2};\n    int &r = d.back();\n    int *p = &d[0];\n    d.push_front(0);\n    d.push_back(3);\n    r = 20;\n    *p = 10;\n    cout << d[0] << d[1] << d[2] << d[3] << endl;', '#include <deque>');
  assert.equal(Buffer.from(runC(src, { lang: 'cpp' }).stdout).toString(), '010203\n');
});
