/**
 * unsupported-names.test.js — 本物の C・C++ にはあるが、まだ対応していないものを、書いた人の誤りのように知らせない（ADR-053。台帳 XR-074）
 *
 * - LATER：gcc・g++ は通す（警告は見ない）プログラム。エンジンは「まだ対応していません」で止まる。日本語・英語・行を確かめる
 * - MISTAKES：本当の書き間違い。gcc・g++ もエラーにする。エンジンは「まだ対応していません」と言わない
 *   （行と文面を gcc・g++ と比べるのは tests/compile-errors/・tests/cpp-compile-errors/）
 * - どちらも、本物の処理系で通る・通らないことを確かめる
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGcc, runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';
import * as C from '../src/lib/c-interpreter.js';
import * as Cpp from '../src/lib/cpp-interpreter.js';
import { cMacroHeaders, cTypeHeaders, cValueHeaders, cppNameHeaders, hasStdMember, isStdHeader } from '../src/engine/known-names.js';

const main = (lang, body) => `int main(${lang === 'c' ? 'void' : ''}) {\n${body}\n    return 0;\n}\n`;
const c = (head, body) => `#include <stdio.h>\n${head}${main('c', body)}`;
const cpp = (head, body) => `#include <iostream>\n${head}${main('cpp', body)}`;
const exists = (ja, en, L) => [`${ja} は ${L} にはありますが、このツールはまだ対応していません`, `${en} exists in ${L}, but it is not supported yet`];
const macro = (n) => [`マクロ ${n} を文・宣言・型に展開する使い方`, `the macro '${n}', which expands to statements, declarations or types, is not supported yet`];

/** [名前, 言語, ソース, 日本語（含む）, 英語（含む）, 行] */
const LATER = [
  // 標準ライブラリの名前
  ['clock_t', 'c', c('#include <time.h>\n', '    clock_t t = 0;\n    (void)t;'), ...exists('clock_t', "'clock_t'", 'C'), 4],
  ['struct tm', 'c', c('#include <time.h>\n', '    struct tm t;\n    t.tm_year = 1;'), ...exists('struct tm', "'struct tm'", 'C'), 4],
  ['CLOCKS_PER_SEC', 'c', c('#include <time.h>\n', '    printf("%d\\n", CLOCKS_PER_SEC > 0);'), ...exists('CLOCKS_PER_SEC', "'CLOCKS_PER_SEC'", 'C'), 4],
  ['strtok', 'c', c('#include <string.h>\n', '    char s[] = "a b";\n    printf("%s\\n", strtok(s, " "));'), ...exists('strtok', "'strtok'", 'C'), 5],
  ['stderr', 'c', c('', '    fputs("a", stderr);'), ...exists('fputs', "'fputs'", 'C'), 3],
  ['wchar_t（C）', 'c', c('#include <stddef.h>\n', '    wchar_t w = 65;\n    (void)w;'), ...exists('wchar_t', "'wchar_t'", 'C'), 4],
  ['<errno.h>', 'c', c('#include <errno.h>\n', '    errno = 0;'), ...exists('ヘッダー <errno.h>', 'the header <errno.h>', 'C'), 2],
  ['ヘッダーの後ろの構文エラーより、ヘッダーを先に', 'c', '#include <complex.h>\nint main(void) {\n    double complex z = 1;\n    return creal(z) > 2;\n}\n', ...exists('ヘッダー <complex.h>', 'the header <complex.h>', 'C'), 1],
  ['<array>', 'cpp', cpp('#include <array>\n', '    std::array<int, 3> a{1, 2, 3};\n    std::cout << a[0];'), ...exists('ヘッダー <array>', 'the header <array>', 'C++'), 2],
  ['<bits/stdc++.h>', 'cpp', '#include <bits/stdc++.h>\nint main() { return 0; }\n', 'ヘッダー <bits/stdc++.h> はまだ対応していません', 'the header <bits/stdc++.h> is not supported yet', 1],
  ['ostream_iterator', 'cpp', cpp('#include <iterator>\nusing namespace std;\n', '    ostream_iterator<int> it(cout, " ");\n    *it = 1;'), ...exists('ostream_iterator', "'ostream_iterator'", 'C++'), 5],
  ['作る式の ostream_iterator', 'cpp', cpp('#include <iterator>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n', '    vector<int> v{1, 2};\n    copy(v.begin(), v.end(), ostream_iterator<int>(cout, " "));'), ...exists('ostream_iterator', "'ostream_iterator'", 'C++'), 8],
  ['std::string_view', 'cpp', cpp('#include <string>\n', '    std::string_view s = "a";\n    std::cout << s;'), ...exists('std::string_view', "'std::string_view'", 'C++'), 4],
  ['string_view', 'cpp', cpp('#include <string>\nusing namespace std;\n', '    string_view s = "a";\n    cout << s;'), ...exists('string_view', "'string_view'", 'C++'), 5],
  ['std::numeric_limits', 'cpp', cpp('#include <chrono>\n', '    std::cout << std::numeric_limits<int>::max();'), ...exists('std::numeric_limits', "'std::numeric_limits'", 'C++'), 4],
  ['std::clog', 'cpp', cpp('', '    std::clog << 1;'), ...exists('std::clog', "'std::clog'", 'C++'), 3],
  ['std::clamp', 'cpp', cpp('#include <algorithm>\n', '    std::cout << std::clamp(5, 1, 3);'), ...exists('std::clamp', "'std::clamp'", 'C++'), 4],
  ['vector の assign', 'cpp', cpp('#include <vector>\n', '    std::vector<int> v;\n    v.assign(3, 1);'), ...exists('vector の assign', "the std::vector member function 'assign'", 'C++'), 5],
  ['map の merge', 'cpp', cpp('#include <map>\n', '    std::map<int, int> m, n;\n    m.merge(n);'), ...exists('map の merge', "the std::map member function 'merge'", 'C++'), 5],
  ['string の find_last_not_of', 'cpp', cpp('#include <string>\n', '    std::string s = "ab";\n    std::cout << s.find_last_not_of("b");'), ...exists('string の find_last_not_of', "the std::string member function 'find_last_not_of'", 'C++'), 5],
  // 文・宣言・型に展開するマクロ
  ['for に展開するマクロ', 'c', c('#define LOOP(i, n) for (int i = 0; i < (n); i++)\n', '    LOOP(k, 3) {\n        printf("%d\\n", k);\n    }'), ...macro('LOOP'), 4],
  ['宣言に展開するマクロ', 'c', c('#define DECL(t, n) t n = 0\n', '    DECL(int, x);\n    printf("%d\\n", x);'), ...macro('DECL'), 4],
  ['2 行に分けた do { } while のマクロ', 'c', c('#define PI 3.14\n#define SWAP(a, b) do { \\\n    int t = a; a = b; b = t; } while (0)\n', '    int x = 1, y = 2;\n    SWAP(x, y);\n    printf("%d %f\\n", x, PI);'), ...macro('SWAP'), 7],
  ['型に展開するマクロ', 'cpp', cpp('#define ll long long\n', '    ll x = 1;\n    std::cout << x;'), ...macro('ll'), 4],
  ['空のマクロ', 'c', c('#define API\nAPI int f(void) { return 1; }\n', '    printf("%d\\n", f());'), ...macro('API'), 3],
  // 読めるが扱わない構文
  ['_Generic', 'c', c('', '    printf("%s\\n", _Generic(1, int: "int", default: "other"));'), '_Generic（', '_Generic is not supported yet', 3],
  ['_Static_assert', 'c', c('_Static_assert(sizeof(int) == 4, "int");\n', '    printf("a\\n");'), 'コンパイルのときの確認（_Static_assert）', 'static assertions are not supported yet', 2],
  ['__func__', 'c', c('', '    printf("%s\\n", __func__);'), '決まった名前 __func__', "the predefined name '__func__' is not supported yet", 3],
  ['__attribute__', 'c', c('__attribute__((noinline)) int f(void) { return 1; }\n', '    printf("%d\\n", f());'), '属性（__attribute__）', '__attribute__ is not supported yet', 2],
  ['名前のない構造体', 'c', c('struct P { struct { int x; }; };\n', '    struct P p;\n    p.x = 1;\n    printf("%d\\n", p.x);'), '構造体の中の名前のない構造体', 'anonymous structs are not supported yet', 2],
  ['古い書き方の関数', 'c', c('int f(a, b) int a; int b; { return a + b; }\n', '    printf("%d\\n", f(1, 2));'), '古い書き方の関数の定義', 'old-style function definitions are not supported yet', 2],
  ['範囲の case', 'c', c('', '    switch (3) { case 1 ... 5: printf("a\\n"); }'), '範囲の case', 'case ranges are not supported yet', 3],
  ['L"…"', 'c', c('#include <stddef.h>\n', '    printf("%d\\n", L"a"[0]);'), 'L を前に付けた文字列・文字', "the literal prefix 'L' is not supported yet", 4],
  ['enum class', 'cpp', cpp('enum class Color { Red, Blue };\n', '    Color k = Color::Red;\n    std::cout << (k == Color::Red);'), '範囲付きの列挙型（enum class）', 'enum class definitions are not supported yet', 2],
  ['enum E : int', 'cpp', cpp('enum E : int { A, B };\n', '    E e = A;\n    std::cout << e;'), 'もとの型を決めた列挙型', 'a fixed underlying type for an enumeration is not supported yet', 2],
  ['if の中の宣言', 'cpp', cpp('', '    if (int n = 3; n > 0) std::cout << n;'), 'if・switch・while の ( ) の中の宣言', 'declarations inside conditions are not supported yet', 3],
  ['if constexpr', 'cpp', cpp('', '    if constexpr (sizeof(int) == 4) std::cout << 1;'), 'if constexpr', "'if constexpr' is not supported yet", 3],
  ['static_assert', 'cpp', cpp('', '    static_assert(sizeof(int) == 4);'), 'コンパイルのときの確認（static_assert）', 'static assertions are not supported yet', 3],
  ['[[nodiscard]]', 'cpp', cpp('[[nodiscard]] int f() { return 1; }\n', '    std::cout << f();'), '属性（[[nodiscard]]）', 'attributes are not supported yet', 2],
  ['and・or', 'cpp', cpp('', '    bool a = true;\n    if (a and a) std::cout << 1;'), '演算子の別の書き方 and（&& と書きます）', "the alternative operator 'and' is not supported yet", 4],
  ['= default', 'cpp', cpp('struct A { A() = default; int v = 1; };\n', '    A a;\n    std::cout << a.v;'), '= default', "'= default' is not supported yet", 2],
  ['dynamic_cast', 'cpp', cpp('struct A { virtual ~A() {} };\nstruct B : public A {};\n', '    A *a = new B;\n    std::cout << (dynamic_cast<B *>(a) != nullptr);\n    delete a;'), 'dynamic_cast', "'dynamic_cast' is not supported yet", 6],
  ['R"(…)"', 'cpp', cpp('', '    std::cout << R"(a\\n)";'), 'R を前に付けた文字列・文字', "the literal prefix 'R' is not supported yet", 3],
  ['typename C::value_type', 'cpp', cpp('#include <vector>\ntemplate <typename C> int f(const C &c) { typename C::value_type x = c[0]; return x; }\n', '    std::vector<int> v{3};\n    std::cout << f(v);'), '型パラメータの中の型（typename C::…）', 'dependent type names are not supported yet', 3],
  ['constexpr の関数で決める大きさ', 'cpp', cpp('constexpr int sq(int x) { return x * x; }\n', '    int a[sq(2)] = {1};\n    std::cout << a[0];'), 'constexpr の関数で決める配列の大きさ', 'array sizes computed by constexpr functions are not supported yet', 4],
  ['引数の名前が、外の定数を隠す', 'cpp', cpp('const int N = 3;\nint f(int N) {\n    int a[N];\n    a[0] = 1;\n    return a[0];\n}\n', '    std::cout << f(5) + N;'), '可変長の配列', 'variable length arrays are not supported yet', 4],
  ['関数へのポインタの using', 'cpp', cpp('using F = int (*)(int);\n', '    F f = nullptr;\n    std::cout << (f == nullptr);'), 'この形の型の別名', 'this form of type alias declaration is not supported yet', 2],
];

/** 本当の書き間違い：[名前, 言語, ソース, 日本語（含む）, 英語（含む）, 行] */
const MISTAKES = [
  ['; の忘れ（マクロのある行）', 'c', c('#define SQ(x) ((x) * (x))\n', '    int a = SQ(3)\n    printf("%d\\n", a);'), '「;」', "expected ',' or ';' before 'printf'", 5],
  ['; の忘れ（次の行が文に展開するマクロ）', 'c', c('#define LOOP(i, n) for (int i = 0; i < (n); i++)\n', '    int x = 3\n    LOOP(k, 3) printf("%d\\n", x);'), '「;」', "expected ',' or ';' before", 5],
  ['; の忘れ（次の行がまだの構文）', 'cpp', cpp('', '    int x = 1\n    static_assert(true);'), '「;」', "expected ',' or ';' before 'static_assert'", 4],
  ['; の忘れ（後ろにまだの構文）', 'c', c('', '    int x = 5\n    printf("%s", __func__);'), '「;」', "expected ',' or ';' before 'printf'", 4],
  ['まだの構文より前の行の、; のほかの誤り', 'c', c('', '    itn x = 1;\n    _Static_assert(1, "a");'), '型 itn が見つかりません', "unknown type name 'itn'", 3],
  ['vector の push_front', 'cpp', cpp('#include <vector>\n', '    std::vector<int> v;\n    v.push_front(1);'), '先頭に足す・先頭を消すには deque を使う', "'class std::vector<int>' has no member named 'push_front'", 5],
  ['pritnf', 'c', c('', '    pritnf("a");'), 'pritnf が宣言されていません', "'pritnf' undeclared", 3],
  ['itn', 'c', c('', '    itn x = 1;'), '型 itn が見つかりません', "unknown type name 'itn'", 3],
  ['<stdoi.h>', 'c', '#include <stdoi.h>\nint main(void) { return 0; }\n', 'ヘッダー <stdoi.h> が見つかりません（つづりを確かめてください。まだ対応していないだけかもしれません）', 'stdoi.h: No such file or directory (<stdoi.h>: check the spelling; it may also just not be supported yet)', 1],
  ['time_t の #include 忘れ', 'c', c('', '    time_t t = 0;\n    (void)t;'), '型 time_t が見つかりません（time_t を使うには、<time.h> を #include します）', "unknown type name 'time_t'", 3],
  ['vectr', 'cpp', cpp('#include <vector>\nusing namespace std;\n', '    vectr<int> v;'), 'テンプレート vectr が見つかりません（つづりを確かめてください）', "'vectr' was not declared in this scope", 5],
  ['std::vectr', 'cpp', cpp('#include <vector>\n', '    std::vectr<int> v;'), 'テンプレート std::vectr が見つかりません（つづりを確かめてください）', "'vectr' is not a member of 'std'", 4],
  ['std::strng', 'cpp', cpp('', '    std::strng s;'), '型 std::strng が見つかりません（つづりを確かめてください）', "'strng' is not a member of 'std'", 3],
  ['std::coutt', 'cpp', cpp('', '    std::coutt << 1;'), 'std::coutt は標準ライブラリにありません（つづりを確かめてください）', "'coutt' is not a member of 'std'", 3],
  ['v.psuh_back', 'cpp', cpp('#include <vector>\n', '    std::vector<int> v;\n    v.psuh_back(1);'), 'vector に psuh_back というメンバー関数はありません（つづりを確かめてください）', "'class std::vector<int>' has no member named 'psuh_back'", 5],
  ['s.lenght', 'cpp', cpp('#include <string>\n', '    std::string s;\n    s.lenght();'), 'string に lenght というメンバー関数はありません', "has no member named 'lenght'", 5],
  ['std::numeric_limits の #include 忘れ', 'cpp', cpp('', '    std::cout << std::numeric_limits<int>::max();'), 'std::numeric_limits は、<limits> を #include すると使えます', "'numeric_limits' is not a member of 'std'", 3],
  ['constexpr に動かすまで決まらない値', 'cpp', cpp('', '    int n = 3;\n    const int k = n;\n    constexpr int m = k;'), 'k は動かすまで決まりません', "the value of 'k' is not usable in a constant expression", 5],
  ['constexpr の変数に値がない', 'cpp', cpp('', '    constexpr int m;'), 'constexpr の変数 m には、宣言のときに値を書きます', "uninitialized 'const m'", 3],
];

const failure = (src, lang) => { try { runC(src, { lang }); } catch (e) { return e; } return null; };
const messages = (src, lang) => ['ja', 'en'].map(l => (lang === 'c' ? C : Cpp).run(src, { lang: l }).error?.message);
const compiles = (src, lang) => !(lang === 'c' ? runGcc(src) : runGpp(src)).compileError;

for (const [name, lang, src, ja, en, line] of LATER) {
  test(`ADR-053: まだ対応していないと知らせる：${name}`, () => {
    assert.ok(compiles(src, lang), '本物の処理系で通らない');
    const e = failure(src, lang);
    assert.equal(e?.unsupported, true, e?.message);
    assert.equal(e.line, line);
    const [j, n] = messages(src, lang);
    assert.ok(j.includes(ja) && j.includes('まだ対応していません'), j);
    assert.ok(n.includes(en), n);
  });
}

for (const [name, lang, src, ja, en, line] of MISTAKES) {
  test(`ADR-053: 本当の書き間違いを「まだ」と言わない：${name}`, () => {
    if (name !== 'pritnf' || lang !== 'c') assert.ok(!compiles(src, lang), '本物の処理系で通る');   // pritnf は gcc 13 では警告とリンクの失敗
    const e = failure(src, lang);
    assert.ok(e && !e.unsupported, e?.message);
    assert.equal(e.line, line);
    const [j, n] = messages(src, lang);
    assert.ok(j.includes(ja), j);
    assert.ok(n.includes(en), n);
  });
}

test('ADR-053: 文に展開するマクロの本体に ; の忘れもあるとき、マクロの行では、マクロの使い方が未対応だと知らせる', () => {
  const e = failure(c('#define LOOP(i, n) for (int i = 0; i < (n); i++)\n', '    LOOP(k, 3) {\n        printf("%d\\n", k)\n    }'), 'c');
  assert.equal(e.unsupported, true, e.message);
  assert.equal(e.line, 4);
});

test('ADR-053: 名前の表：よく使う名前を引け、勧めるヘッダーが先頭にある', () => {
  assert.equal(cppNameHeaders('array')[0], 'array');
  assert.equal(cppNameHeaders('unique_ptr')[0], 'memory');
  assert.equal(cppNameHeaders('stringstream')[0], 'sstream');
  assert.equal(cppNameHeaders('strlen')[0], 'cstring');
  assert.equal(cTypeHeaders('FILE')[0], 'stdio.h');
  assert.equal(cValueHeaders('strtok')[0], 'string.h');
  assert.equal(cMacroHeaders('CLOCKS_PER_SEC')[0], 'time.h');
  assert.equal(cppNameHeaders('vectr'), null);
  assert.ok(hasStdMember('vector', 'assign') && !hasStdMember('vector', 'push_front') && !hasStdMember('string', 'lenght'));
  assert.ok(isStdHeader('c', 'errno.h') && isStdHeader('cpp', 'errno.h') && !isStdHeader('c', 'array') && !isStdHeader('cpp', 'iostrem'));
});
