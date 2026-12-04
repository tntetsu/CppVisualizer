/**
 * write-tracking.test.js — 書き込みの追跡（記録の時間を再帰の深さの 2 乗にしない。ADR-017、台帳 XR-019。仕組みは共通コア、C の足し分は src/engine/write-tracking.js。台帳 XR-030）
 *
 * 追跡は、外側のフレームの写しと、書き込みのない物の写しを、前の記録から使い回す。評価器が書き込みを知らせ忘れると、
 * 古い値のまま表示される（落ちないので気づきにくい）。追跡あり・なしのトレースを、イベントごとに同一性の形まで比べる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scope, TrackingRecorder as CoreTrackingRecorder } from 'js-interpreter/core';
import { runC } from '../src/engine/c-debugger.js';
import { TrackingRecorder } from '../src/engine/write-tracking.js';
import { programs, serializeEvent } from '../scripts/compare-traces.mjs';

function traceOf(src, lang, stdin = '', track = true) {
  // 既定は共通コアの TrackingRecorder の static（C の派生クラスに置いても、コアは見ない）
  const saved = CoreTrackingRecorder.trackWrites;
  CoreTrackingRecorder.trackWrites = track;
  try {
    try { return runC(src, { lang, stdin }).trace; } catch (e) { return e.partialTrace ?? []; }
  } finally { CoreTrackingRecorder.trackWrites = saved; }
}

/** 追跡あり・なしで、最初に違うイベントの番号（同じなら -1） */
function firstDiff(src, lang, stdin = '') {
  const a = traceOf(src, lang, stdin, false), b = traceOf(src, lang, stdin, true);
  if (a.length !== b.length) return `長さ ${a.length} と ${b.length}`;
  for (let i = 0; i < a.length; i++) if (serializeEvent(a[i]) !== serializeEvent(b[i])) return i;
  return -1;
}

test('ADR-017：全サンプル・全テストのプログラムで、追跡あり・なしのトレースが同じ（イベントごとに同一性の形まで）', () => {
  const bad = [];
  for (const p of programs()) {
    const d = firstDiff(p.src, p.lang, p.stdin);
    if (d !== -1) bad.push(`${p.name}：${d}`);
  }
  assert.deepEqual(bad, []);
});

const C = (body, pre = '') => `#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n${pre}\nint main(void) {\n${body}\n    return 0;\n}\n`;
const CPP = (body, pre = '') => `#include <iostream>\n#include <string>\n#include <vector>\n#include <map>\n#include <algorithm>\nusing namespace std;\n${pre}\nint main() {\n${body}\n    return 0;\n}\n`;

// 内側の呼び出し（や、ライブラリ）が、外側のフレームから見える変数・物を書き換える形
const PATTERNS = [
  ['C：ポインタで外の変数に書く', 'c', C('    int x = 1;\n    set(&x);\n    printf("%d\\n", x);', 'void set(int *p) {\n    *p = 5;\n}')],
  ['C：配列の引数に書く', 'c', C('    int a[3] = {0};\n    fill(a, 3);\n    printf("%d\\n", a[2]);', 'void fill(int a[], int n) {\n    for (int i = 0; i < n; i++) a[i] = i;\n}')],
  ['C：構造体へのポインタで書く', 'c', C('    struct P q = {1, 2};\n    move(&q);\n    printf("%d\\n", q.x);', 'struct P { int x; int y; };\nvoid move(struct P *p) {\n    p->x = 3;\n    p->y = 4;\n}')],
  ['C：再帰の中の static の変数', 'c', C('    printf("%d\\n", f(3));', 'int f(int n) {\n    static int c = 0;\n    c++;\n    if (n > 0) f(n - 1);\n    return c;\n}')],
  ['C：連結リストを関数の中で伸ばす', 'c', C('    struct Node *h = NULL;\n    push(&h, 1);\n    push(&h, 2);\n    printf("%d\\n", h->v);', 'struct Node { int v; struct Node *next; };\nvoid push(struct Node **h, int v) {\n    struct Node *n = malloc(sizeof(struct Node));\n    n->v = v;\n    n->next = *h;\n    *h = n;\n}')],
  ['C：関数の中で free する', 'c', C('    int *p = malloc(sizeof(int));\n    *p = 1;\n    del(p);\n    p = NULL;', 'void del(int *q) {\n    free(q);\n}')],
  ['C：scanf で外の変数に読む', 'c', C('    int x = 0;\n    rd(&x);\n    printf("%d\\n", x);', 'void rd(int *p) {\n    scanf("%d", p);\n}'), '42'],
  ['C：strcpy・memset・memcpy で外の配列に書く', 'c', C('    char s[8] = "";\n    int a[3] = {1, 2, 3};\n    int b[3] = {0};\n    cp(s, a, b);\n    printf("%s %d\\n", s, b[1]);', 'void cp(char *d, int *a, int *b) {\n    strcpy(d, "hi");\n    memset(a, 0, sizeof(int));\n    memcpy(b, a, 3 * sizeof(int));\n}')],
  ['C：qsort の比べ方の関数の中から、並べ替えの途中の配列が見える', 'c', C('    int a[5] = {5, 3, 4, 1, 2};\n    qsort(a, 5, sizeof(int), cmp);\n    printf("%d\\n", a[0]);', 'int cmp(const void *x, const void *y) {\n    return *(const int *)x - *(const int *)y;\n}')],
  ['C：関数が終わって、外のポインタが指す変数がなくなる', 'c', C('    int *p = NULL;\n    g(&p);\n    int z = 0;\n    z++;', 'void g(int **pp) {\n    int y = 2;\n    *pp = &y;\n    y++;\n}')],
  ['C：ブロックが終わって、外のポインタが指す配列がなくなる', 'c', C('    int *p = NULL;\n    for (int i = 0; i < 2; i++) {\n        int a[2] = {i, i};\n        p = a;\n    }\n    int z = 0;\n    z++;')],
  ['C：グローバル変数を関数の中で書く', 'c', C('    bump();\n    bump();\n    printf("%d\\n", g);', 'int g = 0;\nvoid bump(void) {\n    g++;\n}')],
  ['C++：参照の引数', 'cpp', CPP('    int x = 1;\n    inc(x);\n    cout << x << endl;', 'void inc(int &r) {\n    r++;\n}')],
  ['C++：vector を参照で書き換える', 'cpp', CPP('    vector<int> v = {1, 2};\n    edit(v);\n    cout << v.size() << endl;', 'void edit(vector<int> &v) {\n    v.push_back(3);\n    v.pop_back();\n    v[0] = 9;\n    v.resize(4);\n    v.clear();\n    v.push_back(1);\n}')],
  ['C++：string を参照で書き換える', 'cpp', CPP('    string s = "ab";\n    edit(s);\n    cout << s << endl;', 'void edit(string &s) {\n    s.push_back(\'c\');\n    s[0] = \'x\';\n    s.append("yz");\n    s.pop_back();\n    s.clear();\n    s += "q";\n}')],
  ['C++：map を参照で書き換える', 'cpp', CPP('    map<string, int> m;\n    edit(m);\n    cout << m.size() << endl;', 'void edit(map<string, int> &m) {\n    m["a"] = 1;\n    m["b"] = 2;\n    m["a"] += 5;\n    m.erase("b");\n}')],
  ['C++：ラムダ式で sort（比べ方の関数の中から、並べ替えの途中の vector が見える）', 'cpp', CPP('    vector<int> v = {3, 1, 2, 5, 4};\n    sort(v.begin(), v.end(), [](int a, int b) { return a > b; });\n    cout << v[0] << endl;')],
  ['C++：参照でキャプチャしたラムダ式が外の変数を書く', 'cpp', CPP('    int x = 0;\n    int y = 1;\n    auto f = [&x](int d) { x += d; };\n    auto g = [x]() { return x; };\n    f(2);\n    y = g();\n    f(3);\n    cout << x << y << endl;')],
  ['C++：メンバー関数が外のオブジェクトを書き換える・コンストラクタとデストラクタ', 'cpp', CPP('    Counter c(1);\n    c.add(2);\n    {\n        Counter d(5);\n        d.add(1);\n    }\n    cout << c.get() << endl;', 'class Counter {\n    int n;\npublic:\n    Counter(int x) : n(x) {}\n    ~Counter() { n = 0; }\n    void add(int k) { n += k; }\n    int get() const { return n; }\n};')],
  ['C++：例外がフレームを抜ける', 'cpp', CPP('    int x = 0;\n    try {\n        f(x);\n    } catch (const runtime_error &e) {\n        x = 10;\n    }\n    cout << x << endl;', '#include <stdexcept>\nvoid f(int &x) {\n    x = 1;\n    throw runtime_error("e");\n}')],
  ['C++：cin で参照に読む・new と delete', 'cpp', CPP('    int x = 0;\n    rd(x);\n    int *p = make(x);\n    del(p);\n    p = nullptr;\n    cout << x << endl;', 'void rd(int &r) {\n    cin >> r;\n}\nint *make(int v) {\n    return new int(v);\n}\nvoid del(int *p) {\n    delete p;\n}'), '7'],
  ['C++：仮想関数（コンストラクタの中の型の切り替え）', 'cpp', CPP('    Dog d;\n    Animal *a = &d;\n    cout << a->name() << endl;', 'class Animal {\npublic:\n    Animal() {}\n    virtual ~Animal() {}\n    virtual string name() const { return "animal"; }\n};\nclass Dog : public Animal {\npublic:\n    Dog() {}\n    string name() const override { return "dog"; }\n};')],
];

test('ADR-017：内側の呼び出し・ライブラリが、外側から見える変数・物を書き換える形で、追跡あり・なしのトレースが同じ', () => {
  const bad = [];
  for (const [name, lang, src, stdin = ''] of PATTERNS) {
    const t = traceOf(src, lang, stdin, true);
    assert.ok(t.length > 10, `${name}：トレースが短すぎる（プログラムが止まった？）`);
    const d = firstDiff(src, lang, stdin);
    if (d !== -1) bad.push(`${name}：${d}`);
  }
  assert.deepEqual(bad, []);
});

test('ADR-017：外側のフレームを写す回数が、再帰の深さに比例して増えない（全体が深さの 2 乗にならない）', () => {
  const sum = (n) => C(`    printf("%d\\n", sum(${n}));`, 'int sum(int n) {\n    if (n == 0) return 0;\n    return n + sum(n - 1);\n}');
  const count = (n, track) => {
    const orig = Scope.prototype.snapshotFrom;
    let k = 0;
    Scope.prototype.snapshotFrom = function (...a) { k++; return orig.apply(this, a); };
    try { traceOf(sum(n), 'c', '', track); } finally { Scope.prototype.snapshotFrom = orig; }
    return k;
  };
  const [a, b] = [count(200, true), count(400, true)];
  assert.ok(b < a * 2.5, `深さ 2 倍で写す回数が ${b / a} 倍（追跡あり）`);
  const [c, d] = [count(200, false), count(400, false)];
  assert.ok(d > c * 3.5, `追跡なしは深さの 2 乗のはず（${d / c} 倍）`);
});

test('ADR-017：書き込みのない大きな物は写し直さない（大きな配列を読むだけのループ）', () => {
  const src = C('    int a[400] = {0};\n    int s = 0;\n    for (int i = 0; i < 100; i++) s = s + a[i];\n    printf("%d\\n", s);');
  const count = (track) => {
    const orig = Map.prototype.set;
    let k = 0;
    Map.prototype.set = function (...a) { k++; return orig.apply(this, a); };
    try { traceOf(src, 'c', '', track); } finally { Map.prototype.set = orig; }
    return k;
  };
  const on = count(true), off = count(false);
  assert.ok(on * 5 < off, `写しの対応表への登録：追跡あり ${on}・なし ${off}`);
  assert.equal(firstDiff(src, 'c'), -1);
});

test('ADR-017：1 回のイベントの間に書き込んだスコープが多すぎたら、外側のフレームも写し直す（覚えきれない書き込みを見落とさない）', async () => {
  const { TrackedMap } = await import('../src/engine/write-tracking.js');
  const scope = (parent) => { const s = new Scope(parent); s.bindings = new TrackedMap(s); return s; };
  const g = scope(null);
  const outer = scope(g), inner = scope(g);
  outer.bindings.set('x', 1);
  const rec = new TrackingRecorder(0, { trackWrites: true });
  const node = { type: 'ExpressionStatement', loc: { line: 1, column: 1 } };
  rec.pushFrame({ name: 'f' }, outer);
  rec.exit(rec.enter(node, outer, 0, 1), undefined);
  rec.pushFrame({ name: 'g' }, inner);
  rec.exit(rec.enter(node, inner, 0, 2), undefined);
  // 親のないスコープ（フレームの写しに入らない）に 64 回書いてから、外側のフレームの変数を書き換える
  for (let i = 0; i < 64; i++) scope(null).bindings.set('t', i);
  outer.bindings.set('x', 2);
  rec.exit(rec.enter(node, inner, 0, 2), undefined);
  assert.equal(rec.trace.at(-1).frameEnvs[0].x, 2);
});
