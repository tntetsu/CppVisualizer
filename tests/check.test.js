/**
 * check.test.js — 静的な検査のうち、gcc と文面を比べられないもの
 *
 * gcc ではリンクのエラーになるもの（main がない・定義のない関数）と、gcc が警告だけで通すがエンジンはエラーにするもの
 * （tests/stricter/。gcc の警告と行・文面を比べる）、まだ対応していない構文（tests/unsupported/）。範囲は ADR-004 の追記（Phase 2）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC } from '../src/engine/c-debugger.js';

const err = (src, lang = 'c') => {
  try { runC(src, { lang }); } catch (e) { return e; }
  assert.fail('エラーにならなかった');
};

test('main がない', () => {
  const e = err('int f(void) { return 1; }\n');
  assert.equal(e.name, 'CompileError');
  assert.equal(e.gcc, "undefined reference to `main'");
});

test('宣言だけで定義のない関数を呼ぶ', () => {
  const e = err('int f(int x);\nint main(void) {\n    return f(1);\n}\n');
  assert.equal(e.gcc, "undefined reference to `f'");
  assert.equal(e.line, 3);
});

test('同じ名前の変数を同じブロックで 2 回宣言する', () => {
  const e = err('int main(void) {\n    int x = 1;\n    int x = 2;\n    return 0;\n}\n');
  assert.equal(e.line, 3);
  assert.equal(e.gcc, "redeclaration of 'x' with no linkage");
});

test('中身の定義されていない構造体の変数', () => {
  const e = err('struct P;\nint main(void) {\n    struct P p;\n    return 0;\n}\n');
  assert.equal(e.gcc, "storage size of 'p' isn't known");
});

// tests/stricter/*.c：gcc は警告だけで通すが、エンジンは止めるプログラム（ADR-004 の追記、Phase 2）。
// エンジンの英語の文面と行が、gcc の警告（-Wall -pedantic）のどれか 1 つと同じことを比べる
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGcc, runGpp, gccWarnings } from './tools/gcc-oracle.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
// C は *.c を gcc と、C++ は *.cpp を g++ と比べる（C++ の可変長引数。ADR-032）
const cFiles = (dir) => readdirSync(join(ROOT, dir)).filter(x => x.endsWith('.c') || x.endsWith('.cpp')).sort()
  .map(f => [f, readFileSync(join(ROOT, dir, f), 'utf8'), f.endsWith('.cpp') ? 'cpp' : 'c']);
const runReal = (src, lang) => (lang === 'cpp' ? runGpp : runGcc)(src);

for (const [f, src, lang] of cFiles('tests/stricter')) {
  test(`gcc は警告だけで通すが、エンジンは同じ行・文面で止める：${f}`, () => {
    assert.equal(runReal(src, lang).compileError, null);
    const e = err(src, lang);
    assert.ok(['SyntaxError', 'CompileError'].includes(e.name), e.message);
    // <stdarg.h> の警告（va_start・va_arg）は、目的のファイルまで作ったときだけ出る（ADR-031）
    const warnings = gccWarnings(src, ['-Wall', '-pedantic'], { compile: /<(?:stdarg\.h|cstdarg)>/.test(src), cpp: lang === 'cpp' });
    assert.ok(warnings.some(w => w.line === e.line && w.message === e.gcc),
      `エンジン: ${e.line}行目 ${e.gcc}\ngcc の警告:\n${warnings.map(w => `  ${w.line}行目 ${w.message}`).join('\n')}`);
  });
}

// tests/unsupported/*.c：gcc は警告も出さずに通すが、エンジンがまだ対応していない構文（「まだ対応していません」と知らせる）
for (const [f, src, lang] of cFiles('tests/unsupported')) {
  test(`まだ対応していない構文：${f}`, () => {
    assert.equal(runReal(src, lang).compileError, null);
    assert.deepEqual(gccWarnings(src, ['-Wall'], { cpp: lang === 'cpp' }), []);
    const e = err(src, lang);
    assert.equal(e.unsupported, true, e.message);
  });
}

test('変数のない宣言（int;）は通す（gcc は useless type name の警告）', () => {
  const r = runC('int main(void) {\n    int;\n    return 3;\n}\n');
  assert.equal(r.exitCode, 3);
});

test('書式が文字列リテラルでないときは、実行時に書式と引数の型を照らし合わせる（それまでの出力は残る）', () => {
  const src = '#include <stdio.h>\nint main(void) {\n    char *fmt = "%d\\n";\n    printf("ok\\n");\n    printf(fmt, 1.5);\n    return 0;\n}\n';
  const e = err(src);   // 実行時のエラーは ExecutionError に包まれる（元は e.cause）
  assert.equal(e.cause.name, 'RuntimeError');
  assert.equal(e.cause.kind, 'other');
  assert.equal(e.cause.loc.line, 5);
  assert.equal(e.cause.english, "format '%d' expects argument of type 'int', but argument 2 has type 'double'");
  assert.equal(Buffer.from(e.stdout).toString(), 'ok\n');
});

test('scanf の書式が文字列リテラルでないときも、実行時に照らし合わせる', () => {
  const src = '#include <stdio.h>\nint main(void) {\n    char *fmt = "%d";\n    double x;\n    scanf(fmt, &x);\n    return 0;\n}\n';
  assert.equal(err(src).cause.english, "format '%d' expects argument of type 'int *', but argument 2 has type 'double *'");
});

test('エンジンが対応していない書式の指定（%Lf・%n）は「まだ対応していません」', () => {
  const e = err('#include <stdio.h>\nint main(void) {\n    int n;\n    printf("%Lf %n\\n", 1.0L, &n);\n    return 0;\n}\n');
  assert.match(e.message, /printf の書式 %Lf はまだ対応していません/);
});

test('書式で、gcc が -Wall で警告しないものは通す（%d に unsigned・%p に int *・%c に char・%f に float・%lf）', () => {
  const r = runC('#include <stdio.h>\nint main(void) {\n    unsigned u = 3;\n    int x = 1;\n    char c = 65;\n    float f = 1.5f;\n    printf("%d %x %c %f %lf %zu %5.*f\\n", u, x, c, f, 2.0, sizeof(x), 1, f);\n    printf("%p\\n", (void *)0);\n    printf("%p\\n", &x);\n    return 0;\n}\n');
  assert.match(Buffer.from(r.stdout).toString(), /^3 1 A 1\.500000 2\.000000 4   1\.5\n\(nil\)\n0x[0-9a-f]+\n$/);
});

test('scanf の、エンジンが対応していない書式の指定（%[…]）は「まだ対応していません」', () => {
  const e = err('#include <stdio.h>\nint main(void) {\n    char s[8];\n    scanf("%[a-z]", s);\n    return 0;\n}\n');
  assert.match(e.message, /scanf の書式 %\[ はまだ対応していません/);
});
