/**
 * library.test.js — インタープリター単体の配布物（c-interpreter・cpp-interpreter）を、そのものを import して確かめる（ADR-028）
 *
 * 画面を通さず、scripts/build-lib.mjs で作った配布物（共通コアと @lezer/cpp を中に含めた 1 つの ES モジュール。C と C++ の 2 つ）を、
 * Node とブラウザ（Playwright の Chromium）の両方で import して動かす。JavaVisualizer の tests/library.test.js の写し。
 * - 約束した export の名前の一覧（黙って変えない。変えたら版を上げる）
 * - 配布物とソースで、題材の結果が同じ（まとめ方で壊れていない）
 * - 結果の形（status・output・error・exitCode・leaks）・既定の言語は英語・ステップ実行・値の JSON の形・repr・typeName・traceToJSON
 * - 全部の題材・テストのプログラムのトレースに、表にない値（unknown）とエンジンの内部が出ない
 * - 配布物を読み込んでも、利用者のページのグローバル（BigInt.prototype）を変えない
 * - CLI（c-interpreter-cli.mjs・cpp-interpreter-cli.mjs）
 * - ブラウザで import して Node と同じ結果になる。利用例（lib/example.html）が表を出す
 * - 使い方の説明（docs/library.md・library.en.md）：export がすべて載っている、Known Limitations の例が本当に扱えない、変更の記録に今の版がある
 * ブラウザのポートは 8175（ふさがっていれば次。ほかの画面のテストと並んで動く）。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildLib, changelogHas, coreTag, libNames, releaseTag } from '../scripts/build-lib.mjs';
import { sortVersions } from '../scripts/lib-releases.mjs';
import { traceHash } from '../scripts/compare-lib-release.mjs';
import { unreleasedNote } from '../scripts/lib/unreleased.mjs';
import { programs } from '../scripts/compare-traces.mjs';
import * as sourceC from '../src/lib/c-interpreter.js';
import * as sourceCpp from '../src/lib/cpp-interpreter.js';
import { VERSION } from '../src/lib/version.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const read = (f) => readFileSync(join(ROOT, f), 'utf8');

/** 約束した export（docs/library.md の API の表と同じ） */
const API = ['BUILD', 'VERSION', 'createDebugger', 'repr', 'run', 'toJSON', 'traceToJSON', 'typeName'];

/** main の中身から C のプログラムを作る */
const CP = (body, top = '') => `#include <stdio.h>\n#include <stdlib.h>\n${top}int main(void) {\n${body}\n    return 0;\n}\n`;
/** main の中身から C++ のプログラムを作る */
const PP = (body, top = '') => `#include <iostream>\n#include <string>\n#include <vector>\n#include <map>\nusing namespace std;\n${top}int main() {\n${body}\n    return 0;\n}\n`;

let dir;
let built;
const dist = {};
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cppi-lib-'));
  built = await buildLib({ outDir: dir });
  for (const f of built.files) dist[f.language] = await import(pathToFileURL(f.lib).href);
});
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const cliOf = (language) => built.files.find(f => f.language === language).cli;

// ── 配布物の形 ──

test('ADR-028 決定 1：配布物の export は、約束した名前だけ（C・C++ とも。ソースの入口も同じ）', () => {
  for (const m of [dist.c, dist.cpp, sourceC, sourceCpp]) assert.deepEqual(Object.keys(m).sort(), API);
});

test('ADR-028 決定 1：配布物の名前・Release のタグは 1 つ。BUILD に版・共通コアのタグ（CI と同じ）・言語', () => {
  assert.deepEqual(libNames('c'), { lib: 'c-interpreter.js', cli: 'c-interpreter-cli.mjs' });
  assert.deepEqual(libNames('cpp', '0.1.0'), { lib: 'cpp-interpreter-0.1.0.js', cli: 'cpp-interpreter-cli-0.1.0.mjs' });
  assert.equal(releaseTag('0.1.0'), 'cpp-interpreter-v0.1.0');
  for (const [l, m] of [['c', dist.c], ['cpp', dist.cpp]]) {
    assert.equal(m.VERSION, VERSION);
    assert.equal(m.BUILD.version, VERSION);
    assert.equal(m.BUILD.language, l);
    assert.equal(m.BUILD.core, coreTag());
    assert.match(m.BUILD.coreCommit, /^[0-9a-f]{40}$/);
    assert.equal(m.BUILD.source, false);
  }
  assert.equal(sourceC.BUILD.source, true);
  assert.equal(sourceCpp.BUILD.language, 'cpp');
});

test('ADR-028 決定 1・8：配布物は 1 つのファイルで、外のモジュールを import しない。画面の部品を含まない。先頭にライセンスの表示', () => {
  for (const f of built.files) {
    const text = readFileSync(f.lib, 'utf8');
    assert.doesNotMatch(text, /^\s*import\s.*from\s+['"]/m);
    assert.doesNotMatch(text, /\bimport\(\s*['"]/);
    assert.doesNotMatch(text, /codemirror|js-visualizer|BigInt\.prototype/i, '画面の部品（言語プロファイル）が入っている');
    const head = text.slice(0, 2000);
    for (const name of ['@lezer/cpp', '@lezer/lr', '@lezer/common', 'js-interpreter']) assert.ok(head.includes(name), name);
    assert.match(head, new RegExp(`${f.language}-interpreter ${VERSION.replace(/\./g, '\\.')} — a ${f.language === 'c' ? 'C' : 'C\\+\\+'} interpreter`));
    assert.match(head, /MIT License\. Copyright \(c\) 2026 Tetsuo Tanaka/);
    assert.match(head, /may change in 0\.x/);
  }
});

test('ADR-028 決定 8：配布物を読み込んでも、BigInt.prototype（利用者のページのグローバル）を変えない', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    `await import(${JSON.stringify(pathToFileURL(built.files[0].lib).href)}); await import(${JSON.stringify(pathToFileURL(join(ROOT, 'src/lib/cpp-interpreter.js')).href)});`
    + "console.log(Object.hasOwn(BigInt.prototype, 'toJSON'))"], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), 'false', r.stderr);
});

test('ADR-028：配布物とソースで、全部の題材とテストのプログラムの結果（状態・出力・エラー・終了コード・イベントの数・トレース）が同じ', () => {
  for (const p of programs()) {
    const src = p.lang === 'cpp' ? sourceCpp : sourceC;
    const sum = (lib) => {
      const r = lib.run(p.src, { stdin: p.stdin });
      return { status: r.status, output: r.output, error: r.error, exitCode: r.exitCode, leaks: r.leaks, events: r.trace.length, trace: traceHash(lib, r.trace) };
    };
    assert.deepEqual(sum(dist[p.lang]), sum(src), p.name);
  }
});

// 振る舞いのテストは、配布物とソースの両方で流す（配布物が壊れていないこと。カバレッジは src/lib/ のソースで測る）
for (const [where, LC, LP] of [['配布物', () => dist.c, () => dist.cpp], ['ソース', () => sourceC, () => sourceCpp]]) {
  // ── run の結果 ──

  test(`ADR-028 決定 3（${where}）：run はプログラムの誤りで投げず、状態と、型・文面・位置のそろったエラーを返す。既定の言語は英語`, () => {
    const cases = [
      // 未定義動作：UndefinedBehavior:<種類>。英語は AddressSanitizer・UBSan に寄せた文面
      [LC, CP('    int a[3] = {1, 2, 3};\n    printf("x\\n");\n    printf("%d\\n", a[3]);'), 'runtime-error', ['x'],
        { type: 'UndefinedBehavior:out-of-bounds', message: "index 3 out of bounds for type 'int [3]'", line: 6, column: 20 },
        '配列 a の範囲の外（添字 3）を読もうとしました。添字は 0 から 2 までです'],
      [LC, CP('    int x;\n    int y = x + 1;'), 'runtime-error', [], { type: 'UndefinedBehavior:uninit' }, null],
      [LC, CP('    int *p = NULL;\n    *p = 1;'), 'runtime-error', [], { type: 'UndefinedBehavior:null' }, null],
      [LC, CP('    int *p = malloc(sizeof(int));\n    free(p);\n    free(p);'), 'runtime-error', [], { type: 'UndefinedBehavior:double-free' }, null],
      [LC, CP('    int *p = malloc(sizeof(int));\n    free(p);\n    *p = 1;'), 'runtime-error', [], { type: 'UndefinedBehavior:use-after-free' }, null],
      [LC, CP('    int n = 0;\n    printf("%d\\n", 1 / n);'), 'runtime-error', [], { type: 'UndefinedBehavior:div-zero' }, null],
      [LC, CP('    int a[2], b[2];\n    long d = &a[0] - &b[0];'), 'runtime-error', [], { type: 'UndefinedBehavior:pointer' }, null],
      [LC, CP('    printf("%d\\n", f(0));', 'int f(int x) {\n    if (x) return 1;\n}\n'), 'runtime-error', [], { type: 'UndefinedBehavior:missing-return' }, null],
      // 実行中に見つけた「まだ対応していません」は Unsupported（学習者の誤りと分ける）
      [LC, CP('    int x = 1;\n    char *c = (char *)&x;\n    printf("%d\\n", *c);'), 'runtime-error', [],
        { type: 'Unsupported', message: "access to an object of type 'int' through a pointer to 'char' is not supported" }, null],
      // 捕まえられなかった C++ の例外：投げた型の名前と what()
      [LP, PP('    vector<int> v;\n    cout << "a" << endl;\n    v.at(3);'), 'runtime-error', ['a'],
        { type: 'std::out_of_range', message: 'vector::_M_range_check: __n (which is 3) >= this->size() (which is 0)', line: 9, column: 5 }, null],
      [LP, PP('    throw 42;'), 'runtime-error', [], { type: 'int', message: null }, null],
      [LP, PP('    int n = -1;\n    vector<int> v(n);'), 'runtime-error', [], { type: 'std::length_error', message: 'cannot create std::vector larger than max_size()' }, null],
      // 構文エラー・コンパイルエラー・まだ対応していない構文は syntax-error。type で分ける。英語は gcc の文面
      [LC, CP('    int x = 1'), 'syntax-error', [], { type: 'SyntaxError', message: "expected ',' or ';' before 'return'", line: 5, column: 5 }, null],
      [LC, CP('    int x = y;'), 'syntax-error', [], { type: 'CompileError', message: "'y' undeclared (first use in this function)", line: 4, column: 13 }, null],
      [LC, CP('    void *p = &&end;\n    end: ;'), 'syntax-error', [], { type: 'Unsupported', message: 'the address of a label (&&label) is not supported yet', line: 4, column: 15 }, null],
      // 静的な検査の「まだ対応していません」も Unsupported（CompileError ではない）
      [LC, CP('    char s[] = "a,b";\n    char *t = strtok(s, ",");', '#include <string.h>\n'), 'syntax-error', [], { type: 'Unsupported', line: 6 }, null],
      [LP, CP('    int *a = malloc(sizeof(int));'), 'syntax-error', [], { type: 'CompileError', message: "invalid conversion from 'void*' to 'int*' [-fpermissive]", line: 4, column: 14 }, null],
      [LC, CP('    printf("1\\n");'), 'ok', ['1'], null, null],
    ];
    for (const [L, src, status, output, error, ja] of cases) {
      const r = L().run(src);
      assert.equal(r.status, status, src);
      assert.deepEqual(r.output, output, src);
      if (error === null) assert.equal(r.error, null, src);
      else for (const [k, v] of Object.entries(error)) assert.deepEqual(r.error[k], v, `${src}: ${k}`);
      if (error) assert.deepEqual(Object.keys(r.error), ['type', 'message', 'line', 'column']);
      assert.equal(r.source, src);
      if (status === 'syntax-error') assert.deepEqual(r.trace, [], src);
      if (status === 'runtime-error') assert.ok(r.trace.length > 0, src);
      if (ja !== null) assert.equal(L().run(src, { lang: 'ja' }).error.message, ja, src);
    }
  });

  test(`ADR-028 決定 3・7（${where}）：exit・main の戻り値は exitCode（誤りではない）。解放し忘れは leaks。誤りで止まったら exitCode は null`, () => {
    const r = LC().run('#include <stdlib.h>\nint main(void) {\n    int *q = malloc(sizeof(int) * 4);\n    q[0] = 1;\n    return 3;\n}\n');
    assert.equal(r.status, 'ok');
    assert.equal(r.exitCode, 3);
    assert.deepEqual(r.leaks, [{ bytes: 16, line: 3, type: 'int [4]', alloc: 'malloc' }]);
    assert.match(r.consoleLogs.at(-1).text, /^warning: memory leak: 16 bytes in 1 block was not freed/);
    assert.equal(LC().run(CP('    exit(7);')).exitCode, 7);
    assert.deepEqual(LP().run(PP('    int *p = new int[2];\n    p[0] = 1;')).leaks, [{ bytes: 8, line: 7, type: 'int [2]', alloc: 'new[]' }]);
    const bad = LC().run(CP('    int x;\n    return x;'));
    assert.equal(bad.status, 'runtime-error');
    assert.equal(bad.exitCode, null);
  });

  test(`ADR-028 決定 3（${where}）：深すぎる呼び出しは StackOverflow、上限で止まったら step-limit（type は null）。止まるまでのトレースと出力を返す`, () => {
    const src = CP('    for (int i = 0; ; i++) printf("%d\\n", i);');
    const r = LC().run(src, { maxSteps: 500 });
    assert.equal(r.status, 'step-limit');
    assert.ok(r.trace.length >= 490 && r.trace.length <= 520, String(r.trace.length));
    assert.ok(r.output.length > 5);
    assert.deepEqual(r.error, { type: null, message: 'Execution stopped: exceeded the maximum of 500 steps', line: null, column: null });
    assert.match(LC().run(src, { maxSteps: 500, lang: 'ja' }).error.message, /最大ステップ数 500 を超えた/);
  });

  test(`ADR-028 決定 7（${where}）：scanf・cin は stdin を読む（入力は出力に入らない）。出力は行の配列。consoleLogs に注意と出力`, () => {
    const r = LC().run(CP('    int a, b;\n    scanf("%d %d", &a, &b);\n    printf("%d", a + b);\n    printf("!\\n");\n    printf("end");'), { stdin: '3 4\n' });
    assert.deepEqual(r.output, ['7!', 'end'], '最後の行が改行で終わっていなくても 1 行');
    assert.equal(r.trace[r.consoleLogs.find(l => l.level === 'log').atIndex].nodeType, 'CallExpression');
    assert.deepEqual(LP().run(PP('    string s;\n    int n;\n    cin >> s >> n;\n    cout << s << n * 2 << endl;'), { stdin: 'ab 21' }).output, ['ab42']);
    const warned = LC().run(CP('    int x = 0;\n    if (x = 1) printf("y\\n");'));
    assert.deepEqual(warned.consoleLogs.filter(l => l.level === 'warn').map(l => l.text),
      ["warning (line 4): variable 'x' set but not used", 'warning (line 5): suggest parentheses around assignment used as truth value']);
    assert.match(LC().run(CP('    int x = 0;\n    if (x = 1) printf("y\\n");'), { lang: 'ja' }).consoleLogs[0].text, /^⚠ 注意（4行目）: 変数 x に値を入れていますが/);
  });

  test(`ADR-028（${where}）：使い方の誤り（source が文字列でない・lang が違う）だけは投げる`, () => {
    assert.throws(() => LC().run(42), TypeError);
    assert.throws(() => LC().run(CP(''), { lang: 'fr' }), TypeError);
    assert.throws(() => LC().createDebugger({}), TypeError);
  });

  // ── ステップ実行 ──

  test(`ADR-028（${where}）：createDebugger の humanStep は、画面と同じ所で止まる（for の各回で止まる）`, () => {
    const dbg = LC().createDebugger(LC().run(CP('    int total = 0;\n    for (int i = 0; i < 3; i++) {\n        total += i;\n    }')));
    const lines = [];
    const is = [];
    for (dbg.humanStep(); !dbg.isDone(); dbg.humanStep()) {
      lines.push(dbg.getCurrentEvent().loc.line);
      const v = dbg.getVariables('all');
      if ('i' in v) is.push(v.i);
    }
    assert.deepEqual(lines, [4, 5, 5, 6, 5, 5, 6, 5, 5, 6, 5, 5, 8]);
    assert.deepEqual([...new Set(is)], [0, 1, 2, 3]);
    dbg.humanStepBack();
    assert.equal(dbg.getCurrentEvent().loc.line, 8);
  });

  test(`ADR-028（${where}）：エラーで止まったトレースでもステップ実行できる（出力・コールスタック・戻る）`, () => {
    const r = LC().run(CP('    f(2);\n    f(0);', 'int f(int n) {\n    printf("%d\\n", n);\n    return 10 / n;\n}\n'));
    assert.equal(r.status, 'runtime-error');
    const dbg = LC().createDebugger(r);
    assert.equal(dbg.trace, r.trace);
    dbg.continue([{ line: 5 }]);
    assert.equal(dbg.getCurrentEvent().loc.line, 5);
    assert.deepEqual(dbg.getCallStack().map(f => f.name), ['main', 'f']);
    assert.deepEqual(dbg.getConsoleOutput().map(l => l.text), ['2']);
    while (!dbg.isDone()) dbg.stepIn();
    assert.equal(dbg.cursor, r.trace.length);
    dbg.stepBack();
    assert.equal(dbg.cursor, r.trace.length - 1);
    for (const m of ['stepIn', 'stepOver', 'stepOut', 'stepBack', 'humanStep', 'humanStepBack', 'continue', 'getCurrentEvent', 'getVariables', 'getCallStack', 'getConsoleOutput', 'isDone']) {
      assert.equal(typeof dbg[m], 'function', m);
    }
  });

  // ── 値 ──

  /** main の最後のイベントの、main の変数（と run の結果） */
  const localsOf = (L, src) => {
    const r = L().run(src);
    assert.equal(r.status, 'ok', JSON.stringify(r.error));
    const ev = r.trace.findLast(e => e.callStack.length === 1 && e.env?.[0] && 'done' in e.env[0]);
    return { r, ev, v: ev.env[0] };
  };

  const C_VALUES = CP([
    '    int n = 3;', '    long big = 9223372036854775807L;', '    unsigned long ub = 18446744073709551615UL;', '    double d = 0.5;',
    '    double inf = 1.0 / 0.0;', '    double nan = sqrt(-1.0);', "    char c = 'a';", "    char nl = '\\n';", '    _Bool b = 1;', '    int u;',
    '    int arr[3] = {1, 2, 3};', '    int grid[2][2] = {{1, 2}, {3, 4}};', '    int *p = &arr[1];', '    int *q = &n;', '    int *gp = &g;',
    '    int *nul = NULL;', "    struct P s = {1, 'z'};", '    W w = {2.5};', '    const char *lit = "hi";', '    int *h = malloc(sizeof(int) * 2);',
    '    h[0] = 7;', '    int *fr = malloc(sizeof(int));', '    free(fr);', '    int (*fp)(int, int) = add;', '    int *end = arr + 3;', '    int done = 0;',
  ].join('\n'), '#include <math.h>\nstruct P { int x; char c; };\ntypedef struct { double w; } W;\nint g = 5;\nint add(int a, int b) { return a + b; }\n');

  const CPP_VALUES = PP([
    '    string s = "hi";', '    vector<int> v = {1, 2};', '    map<string, int> m;', '    m["a"] = 1;', '    int x = 4;', '    int &r = x;',
    '    vector<int> &rv = v;', '    auto f = [](int a) { return a + 1; };', '    Node nd(1);', '    Node *hp = new Node(2);', '    Der dd;',
    '    dd.a = 1;', '    dd.b = 2;', '    int *nul = nullptr;', '    int done = 0;',
  ].join('\n'), 'class Node {\npublic:\n    int val;\n    Node *next;\n    Node(int v) : val(v), next(nullptr) {}\n};\n'
    + 'struct Base { int a; virtual ~Base() {} };\nstruct Der : Base { int b; };\n');

  test(`ADR-028 決定 5（${where}）：toJSON は、決まった JSON の形にする（C の値。docs/library.md の表）`, () => {
    const { v } = localsOf(LC, C_VALUES);
    const j = (k) => LC().toJSON(v[k]);
    assert.equal(j('n'), 3);
    assert.deepEqual(j('big'), { type: 'int64', value: '9223372036854775807' });
    assert.deepEqual(j('ub'), { type: 'int64', value: '18446744073709551615' });
    assert.equal(j('d'), 0.5);
    assert.deepEqual(j('inf'), { type: 'double', value: 'Infinity' });
    assert.deepEqual(j('nan'), { type: 'double', value: 'NaN' });
    assert.deepEqual(j('c'), { type: 'char', code: 97, value: 'a' });
    assert.deepEqual(j('nl'), { type: 'char', code: 10 });
    assert.equal(j('b'), true);
    assert.deepEqual(j('u'), { type: 'uninit' });
    assert.deepEqual(j('arr'), { type: 'array', elemType: 'int', id: 1, region: 'stack', address: '0x7ffc00001ff0', items: [1, 2, 3] });
    assert.deepEqual(j('grid').items, [{ type: 'array', elemType: 'int', items: [1, 2] }, { type: 'array', elemType: 'int', items: [3, 4] }], '中の配列は id を持たない');
    assert.deepEqual(j('p'), { type: 'pointer', to: 'int', target: { type: 'array', elemType: 'int', id: 1, region: 'stack', address: '0x7ffc00001ff0', items: [1, 2, 3] },
      offset: 4, path: '[1]', address: '0x7ffc00001ff4' });
    assert.deepEqual(j('q'), { type: 'pointer', to: 'int', variable: 'n', frame: 1, address: j('q').address });
    assert.equal(j('gp').frame, null, 'グローバル変数を指すポインタ');
    assert.equal(j('nul'), null);
    assert.deepEqual(j('s'), { type: 'struct', class: 'P', id: 5, region: 'stack', address: j('s').address, attrs: { x: 1, c: { type: 'char', code: 122, value: 'z' } } });
    assert.equal(j('w').class, 'W', 'typedef だけの構造体は別名');
    assert.equal(j('lit').target.region, 'rodata');
    assert.deepEqual(j('h').target, { type: 'array', elemType: 'int', id: 8, region: 'heap', alloc: 'malloc', address: '0x5555555592a0', items: [7, { type: 'uninit' }] });
    assert.equal(j('fr').target.freed, true);
    assert.deepEqual(j('fp'), { type: 'function', name: 'add' });
    assert.equal(j('end').path, null, '配列の外（1 つ先）を指すポインタの path は null');
    for (const k of Object.keys(v)) assert.doesNotThrow(() => JSON.stringify(j(k)), k);
  });

  test(`ADR-028 決定 5（${where}）：toJSON は、C++ の string・vector・map・参照・ラムダ・クラス・new の領域を決まった形にする`, () => {
    const { v } = localsOf(LP, CPP_VALUES);
    const j = (k) => LP().toJSON(v[k]);
    assert.deepEqual(j('s'), { type: 'string', value: 'hi' });
    assert.deepEqual(j('v'), { type: 'list', class: 'vector<int>', id: 2, region: 'stack', address: j('v').address, items: [1, 2] });
    assert.deepEqual(j('m'), { type: 'map', class: 'map<string, int>', id: 3, region: 'stack', address: j('m').address, entries: [[{ type: 'string', value: 'a' }, 1]] });
    assert.deepEqual(j('r'), { type: 'reference', to: 'int', variable: 'x', frame: 1, address: j('r').address });
    assert.equal(j('rv').type, 'reference');
    assert.equal(j('rv').target.id, 2);
    assert.deepEqual(j('f'), { type: 'lambda', name: 'lambda#1' });
    assert.deepEqual(j('nd').attrs, { val: 1, next: null });
    assert.equal(j('nd').class, 'Node');
    assert.deepEqual(j('hp').target, { type: 'struct', class: 'Node', id: 7, region: 'heap', alloc: 'new', address: j('hp').target.address, attrs: { val: 2, next: null } });
    assert.deepEqual(j('dd').attrs, { a: 1, b: 2 }, '基底クラスのフィールドが先');
    assert.equal(j('nul'), null);
    // catch で受け取った例外
    const r = LP().run(PP('    vector<int> w;\n    try {\n        w.at(2);\n    } catch (out_of_range &e) {\n        cout << e.what() << endl;\n    }', '#include <stdexcept>\n'));
    const e = r.trace.flatMap(ev => ev.env ?? []).find(s => s.e).e;
    assert.deepEqual(LP().toJSON(e).target.items[0], { type: 'exception', class: 'std::out_of_range', message: 'vector::_M_range_check: __n (which is 2) >= this->size() (which is 0)' });
  });

  test(`ADR-028 決定 5（${where}）：箱の id はトレースを通して同じ。同じイベントで 2 度目からは ref`, () => {
    const r = LC().run(CP('    int *a = malloc(sizeof(int) * 2);\n    int *b = a + 1;\n    a[0] = 1;\n    *b = 2;\n    free(a);'));
    const t = LC().traceToJSON(r.trace);
    const ids = new Set();
    for (const ev of t) {
      const env = ev.env[0] ?? {};
      if (env.a?.target?.id) ids.add(env.a.target.id);
      if (env.a?.target?.id && env.b?.target) assert.deepEqual(env.b.target, { type: 'ref', id: env.a.target.id });
    }
    assert.deepEqual([...ids], [1]);
    const last = t.findLast(ev => ev.env[0]?.a);
    assert.equal(last.env[0].a.target.freed, true);
  });

  test(`ADR-028 決定 6（${where}）：repr は画面と同じ C の書き方。typeName は値の型（値だけで決まらない数は null）`, () => {
    const { v } = localsOf(LC, C_VALUES);
    const cases = { n: ['3', null], big: ['9223372036854775807', null], d: ['0.5', null], inf: ['inf', null], nan: ['nan', null], c: ["'a'", 'char'],
      nl: ["'\\n'", 'char'], b: ['true', 'bool'], u: ['?', null], arr: ['{1, 2, 3}', 'int [3]'], grid: ['{{1, 2}, {3, 4}}', 'int [2][2]'],
      p: ['&arr[1]', 'int *'], q: ['&n', 'int *'], nul: ['NULL', null], s: ["P{1, 'z'}", 'struct P'], w: ['W{2.5}', 'W'], fp: ['add', null] };
    for (const [k, [s, t]] of Object.entries(cases)) {
      assert.equal(LC().repr(v[k]), s, k);
      assert.equal(LC().typeName(v[k]), t, k);
    }
    const { v: w } = localsOf(LP, CPP_VALUES);
    const cpp = { s: ['"hi"', 'string'], v: ['{1, 2}', 'vector<int>'], m: ['{{"a", 1}}', 'map<string, int>'], r: ['4', 'int &'], f: ['lambda#1', 'lambda'],
      nd: ['Node{1, nullptr}', 'Node'], nul: ['nullptr', null] };
    for (const [k, [s, t]] of Object.entries(cpp)) {
      assert.equal(LP().repr(w[k]), s, k);
      assert.equal(LP().typeName(w[k]), t, k);
    }
  });

  test(`ADR-038（${where}）：イテレーターの toJSON は指すコンテナと位置、repr は画面と同じ（→v[1]・→m["b"]・→s{4}・v.end()・使えなくなったら (invalid)）`, () => {
    const src = PP(['    vector<int> v = {10, 20};', '    auto it = v.begin() + 1;', '    auto e = v.end();', '    map<string, int> m = {{"a", 1}, {"b", 2}};', '    auto mi = m.find("b");',
      '    set<int> s = {4, 8};', '    auto si = s.begin();', '    auto gone = s.find(8);', '    s.erase(8);', '    auto se = s.end();', '    string t = "ab";', '    auto ti = t.begin();', '    int done = 1;'].join('\n'), '#include <set>\n');
    const { v } = localsOf(LP, src);
    const cases = { it: ['→v[1]', 'vector<int>::iterator', 1], e: ['v.end()', 'vector<int>::iterator', 2], mi: ['→m["b"]', 'map<string, int>::iterator', 1],
      si: ['→s{4}', 'set<int>::iterator', 0], gone: ['(invalid)', 'set<int>::iterator', null], se: ['s.end()', 'set<int>::iterator', 1], ti: ['→"ab"[0]', 'string::iterator', 0] };
    for (const [k, [s, t, i]] of Object.entries(cases)) {
      assert.equal(LP().repr(v[k]), s, k);
      assert.equal(LP().typeName(v[k]), t, k);
      const j = LP().toJSON(v[k]);
      assert.equal(j.type, 'iterator', k);
      assert.equal(j.index, i, k);
    }
    assert.equal(LP().toJSON(v.gone).erased, true);
    assert.equal(LP().toJSON(v.ti).target.type, 'string');
    // vector が領域を取り直す前に取ったもの（ADR-050）：invalid で、位置は書かない
    const w = localsOf(LP, PP('    vector<int> v = {1};\n    auto it = v.begin();\n    int &r = v[0];\n    int *p = &v[0];\n    v.push_back(2);\n    int done = 1;')).v;
    for (const k of ['it', 'r', 'p']) {
      assert.equal(LP().repr(w[k]), '(invalid)', k);
      assert.equal(LP().toJSON(w[k]).invalid, true, k);
    }
    assert.equal(LP().toJSON(w.it).index, null);
    assert.equal(LP().toJSON(w.p).path, null);
  });

  test(`ADR-028 決定 7（${where}）：traceToJSON は約束した欄だけを書き、JSON にできる（全部の題材）。types は env の名前の宣言の型。env: false で変数と型を省く`, () => {
    const keys = ['phase', 'nodeType', 'loc', 'end', 'depth', 'callDepth', 'callStack', 'matchIdx', 'env', 'types'];
    for (const p of programs().filter(x => x.name.startsWith('samples/'))) {
      const L = p.lang === 'cpp' ? LP : LC;
      const r = L().run(p.src, { stdin: p.stdin });
      const t = L().traceToJSON(r.trace);
      assert.equal(t.length, r.trace.length, p.name);
      for (const ev of t) {
        for (const k of Object.keys(ev)) assert.ok([...keys, 'value', 'flow', 'flows'].includes(k), `${p.name}: ${k}`);   // flow・flows はスレッドを作ったプログラムだけ（ADR-048）
        if ('value' in ev) assert.equal(ev.phase, 'exit', p.name);
        const names = new Set(ev.env.flatMap(s => Object.keys(s)));
        for (const k of Object.keys(ev.types)) assert.ok(names.has(k), `${p.name}: env にない ${k} の型`);
      }
    }
    const src = CP('    int n = 1;\n    double z = f(n);', 'int c = 1;\nint f(int a) {\n    long b = a;\n    return b;\n}\n');
    const t = LC().traceToJSON(LC().run(src).trace);
    const inF = t.findLast(ev => ev.callStack.at(-1)?.name === 'f' && ev.env[0]?.b !== undefined);
    assert.deepEqual(inF.types, { a: 'int', b: 'long', c: 'int' });
    assert.deepEqual(inF.callStack[1], { name: 'f', loc: { line: 10, column: 16 }, callId: 2, args: [1] });
    assert.deepEqual(t.findLast(ev => ev.callStack.length === 1 && ev.env[0]?.z !== undefined).types, { n: 'int', z: 'double', c: 'int' });
    const noEnv = LC().traceToJSON(LC().run(src).trace, { env: false });
    assert.ok(noEnv.every(ev => !('env' in ev) && !('types' in ev)));
  });
}

// ── 内部が漏れない ──

test('ADR-028 決定 5：全部の題材・テストのプログラムのトレースに、表にない値（unknown）とエンジンの内部（JS の関数のソース・内部の印）が出ない。break などの文は値を書かない', () => {
  const dirs = ['samples/c', 'samples/cpp', 'tests/cases', 'tests/cpp-cases', 'tests/notices', 'tests/stricter'];
  const kinds = new Set();
  let n = 0;
  for (const p of [...programs(), ...programsIn(dirs.slice(4))]) {
    const L = p.lang === 'cpp' ? sourceCpp : sourceC;
    const r = L.run(p.src, { stdin: p.stdin });
    n++;
    const walk = (v) => {
      if (v === null || typeof v !== 'object') return;
      assert.ok(v.type !== 'unknown', `${p.name}: ${JSON.stringify(v).slice(0, 120)}`);
      if (v.type) kinds.add(v.type);
      Object.values(v).forEach(walk);
    };
    for (const ev of r.trace) {
      const e = L.traceToJSON([ev])[0];
      const s = JSON.stringify(e);
      assert.doesNotMatch(s, /__c|__type__|=>|function\s*\(|\[native code\]/, `${p.name}: ${s.slice(0, 200)}`);
      if (/^(Break|Continue|Goto)Statement$/.test(e.nodeType) && e.phase === 'exit') assert.ok(!('value' in e), `${p.name}: ${e.nodeType}`);
      walk(e);
    }
  }
  assert.ok(n > 150, String(n));
  for (const k of ['array', 'pointer', 'struct', 'char', 'function', 'uninit', 'string', 'list', 'map', 'reference', 'stream', 'int64']) assert.ok(kinds.has(k), k);
});

/** tests/ の下の、本物と比べないプログラム（注意・gcc より厳しく止めるもの） */
function programsIn(dirs) {
  const list = [];
  for (const d of dirs) {
    for (const f of execFileSync('ls', [join(ROOT, d)], { encoding: 'utf8' }).split('\n').filter(x => /\.(c|cpp)$/.test(x))) {
      list.push({ name: `${d}/${f}`, src: read(`${d}/${f}`), lang: f.endsWith('.cpp') ? 'cpp' : 'c', stdin: '' });
    }
  }
  return list;
}

// ── CLI ──

test('ADR-028 決定 1：CLI（c-interpreter-cli.mjs・cpp-interpreter-cli.mjs）は出力・エラー・トレースの JSON を出す。言語は CLI の名前で決まる', () => {
  const prog = join(dir, 'main.c');
  writeFileSync(prog, CP('    char name[8];\n    scanf("%7s", name);\n    printf("hi %s\\n", name);\n    int a[2] = {0, 0};\n    printf("%d\\n", a[2]);'));
  writeFileSync(join(dir, 'main.stdin'), 'Ann\n');
  const runCli = (language, ...args) => spawnSync(process.execPath, [cliOf(language), ...args], { encoding: 'utf8' });
  const r = runCli('c', prog, '--trace', join(dir, 'out.json'));
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'hi Ann\n');
  assert.match(r.stderr, /^main\.c:8:20: runtime error: index 2 out of bounds for type 'int \[2\]'\n\[trace \d+\]\n$/);
  const out = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
  assert.equal(out.version, VERSION);
  assert.equal(out.language, 'c');
  assert.equal(out.status, 'runtime-error');
  assert.ok(out.trace.length > 10 && 'env' in out.trace[0] && 'types' in out.trace[0]);
  assert.match(runCli('c', prog, '--lang', 'ja').stderr, /^実行時エラー（8行目）: 配列 a の範囲の外/);
  writeFileSync(join(dir, 'other.stdin'), 'Bob\n');
  assert.equal(runCli('c', prog, '--stdin', join(dir, 'other.stdin')).stdout, 'hi Bob\n');
  // C++ の CLI は、拡張子が .c でも C++ として読む
  writeFileSync(prog, CP('    int *p = malloc(sizeof(int));\n    *p = 1;\n    free(p);\n    exit(4);'));
  const c = runCli('c', prog);
  assert.equal(c.status, 4, '終了コードはプログラムと同じ');
  assert.match(runCli('cpp', prog).stderr, /^main\.c:4:14: error: invalid conversion from 'void\*' to 'int\*'/);
  writeFileSync(prog, CP('    int x = 1'));
  assert.match(runCli('c', prog).stderr, /^main\.c:5:5: error: expected ',' or ';' before 'return'\n/);
  assert.match(runCli('c', prog, '--lang', 'ja').stderr, /^構文エラー（5行目）: /);
  writeFileSync(prog, '#include <stdlib.h>\nint main(void) {\n    malloc(4);\n    return 0;\n}\n');
  assert.match(runCli('c', prog).stderr, /^warning: memory leak: 4 bytes/m, '解放し忘れは標準エラーへ');
  const cppProg = join(dir, 'main.cpp');
  writeFileSync(cppProg, PP('    vector<int> v;\n    v.at(1);'));
  assert.match(runCli('cpp', cppProg).stderr, /^terminate called after throwing an instance of 'std::out_of_range'\n {2}what\(\): {2}vector::_M_range_check/);
  writeFileSync(cppProg, PP('    cout << 1 << endl;'));
  const ok = runCli('cpp', cppProg, '--no-env', '--trace', join(dir, 'out.json'));
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, '1\n');
  assert.ok(!('env' in JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8')).trace[0]));
  assert.equal(runCli('c', '--version').stdout.trim(), VERSION);
  assert.equal(runCli('c').status, 2);
  assert.equal(runCli('c', prog, '--lang', 'fr').status, 2);
  assert.equal(runCli('c', join(dir, 'none.c')).status, 2);
  assert.equal(runCli('c', prog, '--stdin', join(dir, 'none.stdin')).status, 2);
  // リポジトリの中の scripts/run.mjs も同じ（CLI の元。拡張子で言語を決める）
  assert.equal(spawnSync(process.execPath, [join(ROOT, 'scripts/run.mjs'), cppProg], { encoding: 'utf8' }).stdout, '1\n');
});

// ── 版・Release ──

test('ADR-028：Release の前に、説明の「変更の記録」（どの深さの見出しでもよい）にその版の行があるかを確かめる', () => {
  const doc = (h) => `# t\n\n## 版と変更の記録\n\n${h} 変更の記録\n\n| 版 | 日付 | 内容 |\n|---|---|---|\n| 0.1.0 | 2026-12-12 | 最初 |\n\n## 作る人へ\n\n| 0.2.0 | x | 別の表 |\n`;
  assert.equal(changelogHas(doc('###'), '0.1.0'), true);
  assert.equal(changelogHas(doc('##'), '0.1.0'), true);
  assert.equal(changelogHas(doc('###'), '0.2.0'), false, '変更の記録の外の表の行を数えた');
  assert.equal(changelogHas(doc('###'), '0.1'), false);
  assert.equal(changelogHas('# t\n\n| 0.1.0 | x | y |\n', '0.1.0'), false, '変更の記録の見出しがない');
  assert.equal(changelogHas(read('docs/library.md'), VERSION), true, 'docs/library.md');
  assert.equal(changelogHas(read('docs/library.en.md').replace('### Change log', '### 変更の記録'), VERSION), true);
});

test('ADR-028：版を新しい順に並べる。Release に出していない変更の知らせ（doctor）', () => {
  assert.deepEqual(sortVersions(['0.1.0', '0.10.0', '0.2.1', '0.2.0', '1.0.0']), ['1.0.0', '0.10.0', '0.2.1', '0.2.0', '0.1.0']);
  const fakeGit = ({ tags = '', changed = '', coreThen = 'a', coreNow = 'a' }) => (args) => {
    if (args[0] === 'tag') return tags;
    if (args[0] === 'diff') return changed;
    if (args[0] === 'show') return `INTERP_CORE_REF: ${args[1].startsWith('HEAD') ? coreNow : coreThen}`;
    return null;
  };
  assert.match(unreleasedNote(fakeGit({})), /まだ Release を出していない/);
  assert.match(unreleasedNote(fakeGit({ tags: 'cpp-interpreter-v0.1.0' })), /cpp-interpreter-v0\.1\.0 の後、配布物の中身は変わっていない/);
  assert.match(unreleasedNote(fakeGit({ tags: 'cpp-interpreter-v0.2.0\ncpp-interpreter-v0.1.0', changed: 'src/engine/parse.js\nsrc/lib/to-json.js' })), /v0\.2\.0 の後に、Release に出していない変更がある（2 個のファイル）/);
  assert.match(unreleasedNote(fakeGit({ tags: 'cpp-interpreter-v0.1.0', coreNow: 'b' })), /（共通コアのタグ）/);
});

test('ADR-028 決定 9：前の版と比べる道具は、トレースをイベントごとにハッシュへ足す（1 本の文字列にしない）', () => {
  const text = read('scripts/compare-lib-release.mjs');
  assert.match(text, /for \(const ev of trace\) h\.update\(JSON\.stringify\(lib\.traceToJSON\(\[ev\]\)\[0\]\) \+ '\\n'\)/);
  assert.doesNotMatch(text, /JSON\.stringify\(lib\.traceToJSON\(r\.trace\)\)/);
  // いちばん大きい題材でも落ちない（同じハッシュ）
  const big = programs().map(p => ({ p, r: (p.lang === 'cpp' ? sourceCpp : sourceC).run(p.src, { stdin: p.stdin }) })).sort((a, b) => b.r.trace.length - a.r.trace.length)[0];
  const lib = big.p.lang === 'cpp' ? sourceCpp : sourceC;
  assert.equal(traceHash(lib, big.r.trace), traceHash(lib, big.r.trace));
});

// ── 文書 ──

test('ADR-028 決定 10：標準ライブラリの数え上げ（tests/library-limits.json）が今のエンジンと同じで、数が docs/library.md の表と合う', async () => {
  const { classify } = await import('./tools/library-limits.mjs');
  const { names, classified } = JSON.parse(read('tests/library-limits.json'));
  assert.deepEqual(classify(names), classified, 'エンジンが変わった：node tests/tools/library-limits.mjs classify で書き直し、docs/library.md の数を直す');
  const count = (groups, k) => Object.values(groups).reduce((n, g) => n + g[k].length, 0);
  const row = (name) => read('docs/library.md').split('\n').find(l => l.includes(name));
  const cells = (l) => l.split('|').slice(3, 6).map(c => c.trim().split(/[（ ]/)[0]);
  const headers = Object.values(classified.c.headers);
  assert.deepEqual(cells(row('C の標準ヘッダー（C17 の 29 個）')), [String(headers.filter(v => v === 'supported').length), String(headers.filter(v => v === 'unsupported').length), '—']);
  for (const [name, groups] of [['使えるヘッダーの関数', classified.c.functions], ['`string`・`vector`・`map` のメンバー関数', classified.cpp.members], ['`<algorithm>`・`<numeric>`・`<string>`', classified.cpp.functions]]) {
    assert.deepEqual(cells(row(name)), ['supported', 'unsupported', 'undeclared'].map(k => String(count(groups, k))), name);
    assert.equal(count(groups, 'internal-error'), 0, `${name} にエンジンの誤りがある`);
  }
});

test('ADR-030：エンジンの標準ライブラリの名前（src/engine/std-names.js）の C の部分は、gcc から取り出した名前（tests/library-limits.json）と同じ', async () => {
  const { STD_C_FUNCTIONS } = await import('../src/engine/std-names.js');
  const { names, classified } = JSON.parse(read('tests/library-limits.json'));
  const supported = Object.keys(classified.c.headers).filter(h => classified.c.headers[h] === 'supported' && names.c.functions[h]?.length);
  assert.deepEqual(STD_C_FUNCTIONS, Object.fromEntries(supported.map(h => [h, names.c.functions[h]])));
});

test('ADR-028 決定 10：docs/library.md・library.en.md に、約束した export がすべて載り、Known Limitations の例は本当に扱えない', () => {
  const rowsOf = (text) => {
    const sec = text.split(/\n## /).find(s => /^(Known Limitations)/.test(s));
    assert.ok(sec, 'Known Limitations の節がない');
    return [...sec.matchAll(/^\|\s*`([^`]+)`\s*\|\s*(C\+\+|C|C・C\+\+|C, C\+\+)\s*\|/gm)].map(m => ({ code: m[1].replace(/\\n/g, '\n'), lang: m[2] }));
  };
  const ja = read('docs/library.md');
  const en = read('docs/library.en.md');
  for (const name of API) {
    assert.ok(ja.includes(`\`${name}`), `library.md に ${name} がない`);
    assert.ok(en.includes(`\`${name}`), `library.en.md に ${name} がない`);
  }
  const rows = rowsOf(ja);
  assert.ok(rows.length >= 15, `例が少ない（${rows.length}）`);
  assert.deepEqual(rowsOf(en).map(r => r.code), rows.map(r => r.code), '日英で Known Limitations の例の並びが違う');
  for (const { code, lang } of rows) {
    for (const l of lang === 'C' ? ['c'] : lang === 'C++' ? ['cpp'] : ['c', 'cpp']) {
      // 例は main の中身（main を含むものはプログラム全体、#include・宣言で始まるものは main の前に置く）
      const top = /^(#include|struct |union |typedef |int [a-z_]+\(|template|class |void [a-z_]+\()/.test(code);
      const src = /\bmain\s*\(/.test(code) ? code : top ? (l === 'cpp' ? PP('', `${code}\n`) : CP('', `${code}\n`)) : (l === 'cpp' ? PP(code) : CP(code));
      const r = dist[l].run(src);
      assert.notEqual(r.status, 'ok', `扱えないと書いたのに動く（${l}）：${code}`);
    }
  }
  for (const text of [ja, en]) assert.match(text, new RegExp(`\\| ${VERSION.replace(/\./g, '\\.')} \\|`), '変更の記録に今の版がない');
});

// ── ブラウザ ──

test('ADR-028：ブラウザで配布物を import して、Node と同じ結果になる。利用例（lib/example.html）が表を出す', async () => {
  const { chromium } = await import('playwright');
  const { serveFree } = await import('../scripts/lib/serve-free.mjs');
  copyFileSync(join(ROOT, 'lib/example.html'), join(dir, 'example.html'));
  writeFileSync(join(dir, 'blank.html'), '<!DOCTYPE html><title>blank</title>');
  const srv = await serveFree({ servedir: dir, host: '127.0.0.1', port: 8175 });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${srv.port}/blank.html`);
    for (const p of [programs().find(x => x.name.endsWith('14_binary_tree.c')), programs().find(x => x.name.endsWith('14_binary_tree.cpp'))]) {
      const inBrowser = await page.evaluate(async ({ src, stdin, lang }) => {
        const m = await import(`./${lang}-interpreter.js`);
        const r = m.run(src, { stdin });
        const dbg = m.createDebugger(r);
        let stops = 0;
        for (dbg.humanStep(); !dbg.isDone(); dbg.humanStep()) stops++;
        return { status: r.status, output: r.output, events: r.trace.length, stops, json: JSON.stringify(m.traceToJSON(r.trace)).length, version: m.VERSION, language: m.BUILD.language };
      }, p);
      const lib = dist[p.lang];
      const r = lib.run(p.src, { stdin: p.stdin });
      const dbg = lib.createDebugger(r);
      let stops = 0;
      for (dbg.humanStep(); !dbg.isDone(); dbg.humanStep()) stops++;
      assert.deepEqual(inBrowser, { status: r.status, output: r.output, events: r.trace.length, stops, json: JSON.stringify(lib.traceToJSON(r.trace)).length, version: VERSION, language: p.lang }, p.name);
    }

    await page.goto(`http://127.0.0.1:${srv.port}/example.html`);
    await page.waitForFunction(() => document.querySelectorAll('#rows tr').length > 0);
    assert.equal(await page.textContent('#status'), 'runtime-error');
    assert.match(await page.textContent('#output'), /^85\nUndefinedBehavior:out-of-bounds: index 3 out of bounds for type 'int \[3\]' \(line 6\)$/);
    assert.ok(await page.locator('#rows tr').count() > 10);
    await page.check('input[value=cpp]');
    await page.fill('#code', '#include <iostream>\nusing namespace std;\nint main() {\n    int n;\n    cin >> n;\n    cout << n * 2 << endl;\n    return 0;\n}\n');
    await page.fill('#stdin', '21');
    await page.click('#run');
    await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('ok'));
    assert.equal(await page.textContent('#status'), 'ok (exit code 0)');
    assert.equal(await page.textContent('#output'), '42');
    assert.match(await page.textContent('#version'), /cpp-interpreter/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await srv.ctx.dispose();
  }
});

test('ADR-028：サイトのビルドは web/lib/ に利用例と配布物を置く。公開のワークフローは、それを Release に出した版に置き換える', () => {
  const ci = read('.github/workflows/ci.yml');
  const build = ci.indexOf('node scripts/build.mjs');
  const fetch = ci.indexOf('run: node scripts/lib-releases.mjs fetch web/lib');
  const upload = ci.indexOf('uses: actions/upload-pages-artifact');
  assert.ok(build > 0 && fetch > build && upload > fetch, '公開のワークフローが、ビルドのあと・アップロードの前に Release の版を取ってきていない');
  assert.match(ci.slice(build, upload), /if: github\.event_name == 'workflow_dispatch'\n\s+env:\n\s+GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(read('scripts/build.mjs'), /copyFileSync\(join\(ROOT, 'lib\/example\.html'\), join\(libDir, 'example\.html'\)\)/);
  // git に入らない（Release に付ける）
  assert.match(read('.gitignore'), /^dist\/$/m);
  assert.equal(execFileSync('git', ['-C', ROOT, 'check-ignore', 'dist/c-interpreter.js'], { encoding: 'utf8' }).trim(), 'dist/c-interpreter.js');
});
