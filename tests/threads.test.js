/**
 * threads.test.js — スレッド（ADR-048 の段階 1）の、本物と比べられない所を、決めた形で確かめる
 *
 * 本物と比べるもの（出力が決まる題材）は tests/cpp-cases の 58〜60（oracle.test.js）、データ競合は race.test.js（TSan）、
 * コンパイルエラーは tests/cpp-compile-errors の thread_*・mutex_*・atomic_*（g++）、まだ対応していない形は tests/unsupported。
 * ここでは、本物では結果が決まらない・止まったまま返らないもの（terminate・デッドロック・二重 lock など）の説明と、
 * 画面に渡す流れの記録（flow・flows）と、スケジューラーの決まり（★3 の止まる所だけで切り替える・★5 の main の終わり）を見る。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runC } from '../src/engine/c-debugger.js';

const H = '#include <iostream>\n#include <thread>\n#include <mutex>\n#include <atomic>\n#include <vector>\n#include <chrono>\n#include <algorithm>\nusing namespace std;\n';
const run = (body, opts = {}) => runC(H + body, { lang: 'cpp', ...opts });
const out = (r) => Buffer.from(r.stdout).toString();

/** 止まったときの誤り（cause）と、それまでの出力 */
function fail(body) {
  try { run(body); } catch (e) { return { ...(e.cause ?? e), message: (e.cause ?? e).message, english: (e.cause ?? e).english, kind: (e.cause ?? e).kind, line: (e.cause ?? e).loc?.line, stdout: e.stdout ? Buffer.from(e.stdout).toString() : '' }; }
  assert.fail('エラーにならなかった');
}

test('join も detach もしない thread の寿命が終わると terminate（本物と同じ文面）', () => {
  const e = fail('void w() {}\nint main() {\n    thread t(w);\n    return 0;\n}\n');
  assert.equal(e.kind, 'terminate');
  assert.equal(e.english, 'terminate called without an active exception');
  assert.match(e.message, /thread 1 \(t\) を join も detach もしないまま、変数 t の寿命が終わりました/);
});

test('vector<thread> の要素を join しないまま壊すと terminate（前の要素から）', () => {
  const e = fail('void w() {}\nint main() {\n    vector<thread> ts;\n    ts.emplace_back(w);\n    ts.emplace_back(w);\n    return 0;\n}\n');
  assert.equal(e.kind, 'terminate');
  assert.match(e.message, /変数 ts\[0\] の寿命/);
});

test('動いている thread に別のスレッドを代入すると terminate。空の thread への代入はよい', () => {
  const e = fail('void w() {}\nint main() {\n    thread t(w);\n    t = thread(w);\n    t.join();\n    return 0;\n}\n');
  assert.equal(e.kind, 'terminate');
  assert.equal(e.line, 12);
  assert.match(e.message, /変数 t に別のスレッドを代入しました/);
  const r = run('void w() { cout << "w" << endl; }\nint main() {\n    thread t;\n    t = thread(w);\n    t.join();\n    return 0;\n}\n');
  assert.equal(out(r), 'w\n');
});

test('二度目の join・detach したあとの join は、本物と同じ std::system_error で止まる', () => {
  for (const [second, why] of [['t.join();', 'もう join した'], ['t.detach();\n    t.join();', 'detach した']]) {
    const e = fail(`void w() {}\nint main() {\n    thread t(w);\n    t.join();\n    ${second}\n    return 0;\n}\n`.replace('t.join();\n    t.detach', 't.detach'));
    assert.equal(e.english, "terminate called after throwing an instance of 'std::system_error'\n  what():  Invalid argument");
    assert.match(e.message, new RegExp(why));
  }
});

test('デッドロック：どのスレッドも動けなくなったら、誰が何を待っているかを説明して止まる', () => {
  const e = fail('mutex a, b;\nint main() {\n    thread t([] { lock_guard<mutex> g(b); this_thread::sleep_for(10ms); lock_guard<mutex> h(a); });\n    lock_guard<mutex> g(a);\n    this_thread::sleep_for(5ms);\n    lock_guard<mutex> h(b);\n    t.join();\n    return 0;\n}\n');
  assert.equal(e.kind, 'deadlock');
  assert.match(e.message, /main/);
  assert.match(e.message, /thread 1 \(t\)/);
});

test('自分で持っている mutex をもう一度 lock・持っていない mutex を unlock すると、未定義動作として止まる', () => {
  const e1 = fail('mutex m;\nint main() {\n    m.lock();\n    m.lock();\n    return 0;\n}\n');
  assert.equal(e1.line, 12);
  assert.match(e1.message, /もう一度 lock しました/);
  const e2 = fail('mutex m;\nint main() {\n    m.unlock();\n    return 0;\n}\n');
  assert.equal(e2.line, 11);
});

test('★5：main が終わったら、detach したスレッドは途中で止まり、そのことを注意で知らせる', () => {
  const r = run('void w() {\n    this_thread::sleep_for(100ms);\n    cout << "late" << endl;\n}\nint main() {\n    thread t(w);\n    t.detach();\n    cout << "main" << endl;\n    return 0;\n}\n', { noticeLang: 'ja' });
  assert.equal(out(r), 'main\n');
  assert.ok(r.consoleLogs.some(l => l.level === 'warn' && /detach したスレッド/.test(l.text)), JSON.stringify(r.consoleLogs));
});

test('★3：スレッドは止まる所（join・sleep_for・mutex・スレッドの終わり）でだけ切り替わり、作った順に動く', () => {
  const r = run('void w(int k) { cout << k << endl; }\nint main() {\n    thread a(w, 1);\n    thread b(w, 2);\n    cout << 0 << endl;\n    a.join();\n    b.join();\n    return 0;\n}\n');
  assert.equal(out(r), '0\n1\n2\n');
});

test('流れの記録：各ステップに今のスレッド（flow）と、すべてのスレッドの名前と状態（flows）が付く', () => {
  const r = run('void w(int k) { cout << k << endl; }\nint main() {\n    thread a(w, 1);\n    a.join();\n    return 0;\n}\n');
  const last = r.trace[r.trace.length - 1];
  assert.deepEqual(last.flows.map(f => [f.name, f.state]), [['main', 'running'], ['thread 1 (a)', 'done']]);
  assert.ok(r.trace.some(e => e.flow === 2), 'スレッドの中のステップがない');
  assert.deepEqual(last.flows[1].createdAt, { line: 11, column: 12 });
});

test('スレッドを使わないプログラムのトレースには、流れの記録を付けない', () => {
  const r = runC('#include <iostream>\nint main() {\n    int x = 1;\n    std::cout << x << std::endl;\n    return 0;\n}\n', { lang: 'cpp' });
  assert.ok(r.trace.every(e => e.flows === undefined && e.flow === undefined));
});

test('★6：for_each に渡した関数の中では、スレッドを止められる（mutex を待つ）', () => {
  const r = run('mutex m;\nint s = 0;\nint main() {\n    vector<int> v = {1, 2, 3};\n    thread t([] { lock_guard<mutex> g(m); this_thread::sleep_for(20ms); s += 10; });\n    this_thread::sleep_for(5ms);\n    for_each(v.begin(), v.end(), [](int x) { lock_guard<mutex> g(m); s += x; });\n    t.join();\n    cout << s << endl;\n    return 0;\n}\n');
  assert.equal(out(r), '16\n');
});

test('スレッドの中で捕まえない例外は、本物と同じく terminate', () => {
  const e = fail('void w() { throw 1; }\nint main() {\n    thread t(w);\n    t.join();\n    return 0;\n}\n');
  assert.equal(e.kind, 'uncaught');
});

test('クラスのフィールドの mutex は、使った式の名前で説明する（c.mu）', () => {
  const e = fail('struct C { mutex mu; };\nint main() {\n    C c;\n    c.mu.lock();\n    c.mu.lock();\n    return 0;\n}\n');
  assert.match(e.message, /mutex c\.mu/);
  const r = run('struct C { mutex mu; int x = 0; };\nint main() {\n    C c;\n    thread t([&c] { lock_guard<mutex> g(c.mu); c.x++; });\n    { lock_guard<mutex> g(c.mu); c.x++; }\n    t.join();\n    cout << c.x << endl;\n    return 0;\n}\n');
  assert.equal(out(r), '2\n');
});

test('atomic の ++ は、ひとまとまりなのでデータ競合にならない', () => {
  const r = run('atomic<int> c(0);\nvoid w() { for (int i = 0; i < 100; i++) c++; }\nint main() {\n    thread a(w), b(w);\n    a.join();\n    b.join();\n    cout << c << endl;\n    return 0;\n}\n');
  assert.equal(out(r), '200\n');
});

test('atomic の store・load は同期になる：atomic の印で知らせたあとの、ふつうの変数の読み出しはデータ競合でない', () => {
  const body = (flag) => `int data = 0;\n${flag}\nint main() {\n    thread t([] { data = 42; ready.store(1); });\n    while (ready.load() == 0) this_thread::sleep_for(1ms);\n    cout << data << endl;\n    t.join();\n    return 0;\n}\n`;
  assert.equal(out(run(body('atomic<int> ready(0);'))), '42\n');
});

test('sleep_for(0ms) は、ほかに動けるスレッドがなければ、そのまま続ける', () => {
  const r = run('int main() {\n    cout << 1 << endl;\n    this_thread::sleep_for(0ms);\n    cout << 2 << endl;\n    return 0;\n}\n');
  assert.equal(out(r), '1\n2\n');
});

test('自分で持っている mutex に try_lock を使うと、未定義動作として止まる。ほかが持っていれば false', () => {
  const e = fail('mutex m;\nint main() {\n    m.lock();\n    m.try_lock();\n    return 0;\n}\n');
  assert.match(e.message, /try_lock を使いました/);
  const r = run('mutex m;\nint main() {\n    thread t([] { m.lock(); this_thread::sleep_for(10ms); m.unlock(); });\n    this_thread::sleep_for(1ms);\n    cout << m.try_lock() << endl;\n    t.join();\n    cout << m.try_lock() << endl;\n    m.unlock();\n    return 0;\n}\n');
  assert.equal(out(r), '0\n1\n');
});
