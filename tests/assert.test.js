/**
 * assert.test.js — 成り立たない assert を本物（gcc・g++ と glibc）と比べる（ADR-051。台帳 XR-075）
 *
 * 本物は、標準エラー出力に「a.out: main.c:行: 関数: Assertion `条件' failed.」と出して、SIGABRT で異常終了する。
 * エンジンは同じ行で止まり、英語の文面は本物の「Assertion `条件' failed.」と同じ。条件の文字（空白を詰めた、書いたとおりの式）も比べる。
 * 成り立つ assert・NDEBUG は tests/cases/37・38 と tests/cpp-cases/70（oracle.test.js・line-state.test.js）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGcc, runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';

/** 本物の標準エラー出力の「main.c:行: 関数: Assertion `条件' failed.」 */
function realFailure(real) {
  const m = real.stderr.match(/main\.(?:c|cpp):(\d+): (.*): (Assertion `.*' failed\.)/);
  assert.ok(m, `本物が assert で止まらない：${real.stderr}`);
  return { line: Number(m[1]), fn: m[2], text: m[3] };
}

function engineFailure(src, lang) {
  try { runC(src, { lang }); } catch (e) {
    return { kind: e.cause?.kind, line: e.cause?.loc?.line, text: e.cause?.english, ja: e.message, out: Buffer.from(e.stdout ?? []).toString() };
  }
  assert.fail('エンジンが assert で止まらなかった');
}

const C_CASES = [
  ['条件が 0', '#include <assert.h>\n#include <stdio.h>\n\nint main(void) {\n    int x = 0;\n    printf("before\\n");\n    assert(x > 0);\n    printf("after\\n");\n    return 0;\n}\n', 'before\n'],
  ['呼んだ関数の中', '#include <assert.h>\n#include <stdio.h>\n\nint half(int n) {\n    assert(n % 2 == 0);\n    return n / 2;\n}\n\nint main(void) {\n    printf("%d\\n", half(4));\n    printf("%d\\n", half(3));\n    return 0;\n}\n', '2\n'],
  ['空白の多い条件と文字列の説明', '#include <assert.h>\n#include <stddef.h>\n\nint main(void) {\n    int n = 3;\n    assert(n   ==  4   &&  "n  is   four");\n    return 0;\n}\n', ''],
  ['NULL のポインタ', '#include <assert.h>\n#include <stddef.h>\n\nint main(void) {\n    int *p = NULL;\n    assert(p);\n    return 0;\n}\n', ''],
  ['0.0', '#include <assert.h>\n\nint main(void) {\n    double d = 0.0;\n    assert(d);\n    return 0;\n}\n', ''],
  ['マクロを使った条件（展開する前の文字で出る）', '#include <assert.h>\n#define LIMIT 10\n\nint main(void) {\n    int n = 11;\n    assert(n <= LIMIT);\n    return 0;\n}\n', ''],
];
for (const [name, src, out] of C_CASES) {
  test(`ADR-051：成り立たない assert は、gcc のプログラムと同じ行・同じ文面で止まる（C）: ${name}`, () => {
    const real = runGcc(src);
    assert.equal(real.compileError, null, real.compileError);
    assert.equal(real.signal, 'SIGABRT');
    const r = realFailure(real);
    const mine = engineFailure(src, 'c');
    assert.deepEqual({ kind: mine.kind, line: mine.line, text: mine.text }, { kind: 'assert', line: r.line, text: r.text });
    assert.ok(mine.ja.includes(`関数 ${r.fn}`), mine.ja);   // 日本語の説明に、本物と同じ関数の名前
    assert.equal(mine.out, out);   // 止まる前の出力は残る（本物はパイプに書いた分を流さずに終わるので、比べない）
  });
}

const CPP_CASES = [
  ['条件が false', '#include <cassert>\n#include <iostream>\nusing namespace std;\n\nint main() {\n    bool ok = false;\n    cout << "before" << endl;\n    assert(ok);\n    return 0;\n}\n', 'before\n'],
  ['メンバー関数の中', '#include <cassert>\n#include <vector>\nusing namespace std;\n\nstruct Stack {\n    vector<int> items;\n    int pop() {\n        assert(!items.empty());\n        int x = items.back();\n        items.pop_back();\n        return x;\n    }\n};\n\nint main() {\n    Stack s;\n    return s.pop();\n}\n', ''],
  ['nullptr', '#include <cassert>\n\nint main() {\n    int *p = nullptr;\n    assert(p != nullptr);\n    return 0;\n}\n', ''],
  ['<assert.h> でも同じ', '#include <assert.h>\n\nint main() {\n    int n = 1;\n    assert(n == 2);\n    return 0;\n}\n', ''],
];
for (const [name, src, out] of CPP_CASES) {
  test(`ADR-051：成り立たない assert は、g++ のプログラムと同じ行・同じ文面で止まる（C++）: ${name}`, () => {
    const real = runGpp(src);
    assert.equal(real.compileError, null, real.compileError);
    assert.equal(real.signal, 'SIGABRT');
    const r = realFailure(real);
    const mine = engineFailure(src, 'cpp');
    assert.deepEqual({ kind: mine.kind, line: mine.line, text: mine.text }, { kind: 'assert', line: r.line, text: r.text });
    assert.equal(mine.out, out);
  });
}

test('ADR-051：値を入れていない変数を assert の条件で読むと、未定義動作として止める（assert の失敗とは言わない）', () => {
  const mine = engineFailure('#include <assert.h>\n\nint main(void) {\n    int x;\n    assert(x == 0);\n    return 0;\n}\n', 'c');
  assert.deepEqual({ kind: mine.kind, line: mine.line }, { kind: 'uninit', line: 5 });
});

test('ADR-051：C で #include <assert.h> を忘れると、gcc の警告と同じ文面で止める（本物はリンクで失敗する）', () => {
  const src = '#include <stdio.h>\n\nint main(void) {\n    int n = 1;\n    assert(n == 1);\n    return 0;\n}\n';
  const real = runGcc(src);   // gcc 13 は警告（implicit declaration of function 'assert'）だけで通し、リンクで失敗する
  assert.match(real.compileError, /undefined reference to .assert./);
  let err = null;
  try { runC(src); } catch (e) { err = e; }
  assert.deepEqual({ name: err?.name, line: err?.line, gcc: err?.gcc }, { name: 'CompileError', line: 5, gcc: "implicit declaration of function 'assert'" });
  assert.match(err.message, /#include <assert\.h> が必要です/);
});

test('ADR-051：assert という名前の自分の関数・変数は、そのまま使える（<assert.h> を読み込んでいないとき）', () => {
  const src = '#include <stdio.h>\n\nint assert(int n) {\n    return n + 1;\n}\n\nint main(void) {\n    printf("%d\\n", assert(2));\n    return 0;\n}\n';
  assert.equal(runGcc(src).stdout.toString(), '3\n');
  assert.equal(Buffer.from(runC(src).stdout).toString(), '3\n');
});
