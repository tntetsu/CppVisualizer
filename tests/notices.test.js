/**
 * notices.test.js — 注意（gcc が -Wall で警告するが、意味は決まっているので止めない書き方。ADR-007）
 *
 * tests/notices/*.c・サンプル・比較のケースのすべてで、エンジンの注意（行と英語の文面）が、gcc の警告のうち
 * エンジンが扱う種類（IMPLEMENTED）と、過不足なく同じことを比べる。注意のあるプログラムは止めずに実行し、
 * 出力が gcc と同じことも確かめる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gccCompileWarnings, runGcc } from './tools/gcc-oracle.js';
import { parse } from '../src/engine/parse.js';
import { check } from '../src/engine/check.js';
import { collectNotices, noticeText } from '../src/engine/notices.js';
import { runC, CDebugger } from '../src/engine/c-debugger.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const IMPLEMENTED = new Set(['parentheses', 'dangling-else', 'misleading-indentation', 'unused-variable', 'unused-but-set-variable',
  'unused-value', 'sizeof-array-argument', 'return-local-addr', 'return-type', 'format-extra-args', 'address', 'char-subscripts', 'unused-result',
  'unused-label']);   // unused-label は ADR-049
/** -Wunused-result はエンジンが扱う std::async（ADR-048 段階 2）の分だけ比べる（s.at(10); などの nodiscard はまだ） */
const handled = (w) => IMPLEMENTED.has(w.flag) && (w.flag !== 'unused-result' || w.message.includes(' std::async('));

const files = ['tests/notices', 'samples/c', 'tests/cases']
  .flatMap(d => readdirSync(join(ROOT, d)).filter(f => f.endsWith('.c')).sort().map(f => `${d}/${f}`));

for (const f of files) {
  test(`注意が gcc の警告と同じ：${f}`, () => {
    const src = readFileSync(join(ROOT, f), 'utf8');
    const gcc = gccCompileWarnings(src).filter(handled).map(w => `${w.line} ${w.message}`).sort();
    const ours = collectNotices(check(parse(src))).map(n => `${n.line} ${n.en}`).sort();
    assert.deepEqual(ours, gcc);
  });
}

// C++（ADR-009）：C++ のケース・サンプルの注意を、g++ -Wall の警告と比べる
const cppFiles = ['tests/cpp-cases', 'samples/cpp'].filter(d => existsSync(join(ROOT, d)))
  .flatMap(d => readdirSync(join(ROOT, d)).filter(f => f.endsWith('.cpp')).sort().map(f => `${d}/${f}`));
for (const f of cppFiles) {
  test(`注意が g++ の警告と同じ：${f}`, () => {
    const src = readFileSync(join(ROOT, f), 'utf8');
    const gpp = gccCompileWarnings(src, ['-Wall'], { cpp: true }).filter(handled).map(w => `${w.line} ${w.message}`).sort();
    const ours = collectNotices(check(parse(src, { lang: 'cpp' }))).map(n => `${n.line} ${n.en}`).sort();
    assert.deepEqual(ours, gpp);
  });
}

for (const f of readdirSync(join(ROOT, 'tests/notices')).filter(x => x.endsWith('.c')).sort()) {
  test(`注意のあるプログラムは止めずに実行し、出力は gcc と同じ：${f}`, () => {
    const src = readFileSync(join(ROOT, 'tests/notices', f), 'utf8');
    const stdinFile = join(ROOT, 'tests/notices', f.replace(/\.c$/, '.stdin'));
    const stdin = existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '';
    const real = runGcc(src, stdin);
    assert.equal(real.compileError, null);
    const ours = runC(src, { stdin });
    assert.equal(Buffer.from(ours.stdout).toString(), real.stdout.toString());
    assert.equal(ours.exitCode, real.exitCode);
  });
}

test('注意の文：日本語は説明、英語は gcc と同じ文面（warning (line N): …）', () => {
  const n = collectNotices(check(parse('int main(void) {\n    int x = 0;\n    if (x = 1) {\n        return 1;\n    }\n    return 0;\n}\n'))).find(x => x.flag === 'parentheses');
  assert.equal(noticeText(n, 'en'), 'warning (line 3): suggest parentheses around assignment used as truth value');
  assert.match(noticeText(n, 'ja'), /^⚠ 注意（3行目）: if の条件で = を使っています。比べるなら == です/);
});

test('注意は、コンソールの最初の行（warn）として、最初のステップから見える。言語を渡さなければ出さない', () => {
  const src = '#include <stdio.h>\nint main(void) {\n    int unused = 1;\n    printf("x\\n");\n    return 0;\n}\n';
  const dbg = new CDebugger(src, { noticeLang: 'ja' });
  assert.deepEqual(dbg.consoleLogs[0], { atIndex: 0, level: 'warn', text: '⚠ 注意（3行目）: 変数 unused は使われていません' });
  assert.equal(new CDebugger(src).consoleLogs.filter(l => l.level === 'warn').length, 0);
});
