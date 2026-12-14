/**
 * goto.test.js — ラベルと goto（ADR-049）で決めた振る舞い
 *
 * 出力は本物（gcc・g++）と比べる。本物と比べられない所（宣言を飛び越えた変数の未初期化の読み出し・注意の有無）は、決めた形を確かめる。
 * gdb と変数の状態の列を比べる題材は tests/cases/33・34 と tests/cpp-cases/66。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC } from '../src/engine/c-debugger.js';
import { runGcc, runGpp, gccCompileWarnings } from './tools/gcc-oracle.js';
import { collectNotices } from '../src/engine/notices.js';
import { parse } from '../src/engine/parse.js';
import { check } from '../src/engine/check.js';

const out = (src, lang = 'c') => Buffer.from(runC(src, { lang }).stdout).toString();
const real = (src, lang = 'c') => Buffer.from((lang === 'cpp' ? runGpp : runGcc)(src).stdout).toString();
const same = (src, lang = 'c') => assert.equal(out(src, lang), real(src, lang));
const fail = (src, lang = 'c') => { try { runC(src, { lang }); } catch (e) { return e; } assert.fail('止まらなかった'); };
const notices = (src, lang = 'c') => { const ast = parse(src, { lang }); check(ast); return collectNotices(ast).map(n => `${n.line} ${n.en}`); };
const C = (body, pre = '') => `#include <stdio.h>\n${pre}int main(void) {\n${body}    return 0;\n}\n`;
const CPP = (body, pre = '') => `#include <iostream>\nusing namespace std;\n${pre}int main() {\n${body}    return 0;\n}\n`;

test('C：前へ飛んで宣言を飛び越えた変数は、値を入れていない状態で作る（読むと未初期化の読み出しで止める。★2 案 a）', () => {
  const e = fail(C('    goto skip;\n    int x = 5;\nskip:\n    printf("%d\\n", x);\n'));
  assert.match(e.message, /x/);
  assert.equal((e.cause ?? e).kind, 'uninit');
});

test('C：飛び越えた変数に、あとで値を入れてから読むのは正しい（gcc と同じ出力）', () => {
  same(C('    goto skip;\n    int x = 5;\nskip:\n    x = 7;\n    printf("%d\\n", x);\n'));
});

test('C：後ろへ飛んで宣言の前に戻ると、宣言がもう一度動く（ラベルのすぐ後の宣言・ブロックの終わりのラベルも読める）', () => {
  const src = C('    int i = 0;\nagain:\n    int y = i * 10;\n    i++;\n    if (i < 3) goto again;\n    printf("%d %d\\n", i, y);\n    {\n        goto end;\n    end:\n    }\n');
  assert.equal(out(src), '3 20\n');
  same(src);
});

test('C：続けて書いたラベル（a: b:）は、どちらへも飛べる', () => {
  same(C('    int n = 0;\na:\nb:\n    n++;\n    if (n == 1) goto a;\n    if (n == 2) goto b;\n    printf("%d\\n", n);\n'));
});

test('C：switch の中から外のラベルへ飛べる', () => {
  same(C('    for (int i = 0; i < 5; i++) {\n        switch (i) {\n        case 3:\n            goto out;\n        default:\n            printf("%d\\n", i);\n        }\n    }\nout:\n    printf("out\\n");\n'));
});

test('C：if の本体のラベル（if (x) L: 文）も読める。外からその中へ飛ぶのは「まだ」（★1 案 a）', () => {
  same(C('    int n = 1;\n    if (n) one: printf("one\\n");\n    n++;\n    if (n < 3) goto again;\n    return 0;\nagain:\n    printf("again\\n");\n'));
  const e = fail(C('    int n = 0;\n    goto one;\n    if (n) one: printf("one\\n");\n'));
  assert.equal(e.gcc, 'jumping into a block with goto is not supported yet');
});

test('C++：ラムダ式の本体のラベルは、外の関数のラベルと別（中で飛べる・外のラベルへは g++ と同じ誤り）', () => {
  same(CPP('    auto f = [](int n) {\n        int s = 0;\n    loop:\n        s += n;\n        if (--n > 0) goto loop;\n        return s;\n    };\n    cout << f(4) << endl;\n'), 'cpp');
  const e = fail(CPP('    auto f = [] {\n        goto out;\n    };\n    f();\nout:\n'), 'cpp');
  assert.equal(e.gcc, "label 'out' used but not defined");
});

test('C++：初期化子のない数・ポインタの宣言は飛び越えてよい（g++ も通す）。string は飛び越えられない', () => {
  same(CPP('    int n = 0;\n    goto set;\n    int x;\nset:\n    x = 3;\n    cout << n + x << endl;\n'), 'cpp');
  const e = fail('#include <string>\nusing namespace std;\nint main() {\n    goto end;\n    string s;\nend:\n    return 0;\n}\n', 'cpp');
  assert.equal(e.gcc, "jump to label 'end'");
});

test('C++：前へ飛んで入れ子のブロックを抜けると、抜けたブロックのオブジェクトを壊す（g++ と同じ出力）', () => {
  same(CPP('    for (int i = 0; i < 3; i++) {\n        T a(i);\n        if (i == 1) goto out;\n    }\nout:\n    cout << "out" << endl;\n',
    'struct T {\n    int id;\n    T(int i) : id(i) { cout << "make " << id << endl; }\n    ~T() { cout << "drop " << id << endl; }\n};\n'), 'cpp');
});

test('注意：最後が goto の関数を「値を返さずに終わる」と言わない。使わないラベルは gcc と同じ注意', () => {
  const src = '#include <stdio.h>\nint f(void) {\n    int n = 0;\nloop:\n    n++;\n    if (n > 5) return n;\n    goto loop;\n}\nint main(void) {\n    printf("%d\\n", f());\nunused:\n    return 0;\n}\n';
  const gcc = gccCompileWarnings(src).filter(w => ['return-type', 'unused-label'].includes(w.flag)).map(w => `${w.line} ${w.message}`).sort();
  assert.deepEqual(notices(src).sort(), gcc);
  assert.deepEqual(gcc, ["11 label 'unused' defined but not used"]);
});
