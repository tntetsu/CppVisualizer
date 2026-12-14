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
import { makeValueModel } from '../src/lang/c.js';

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

// ── 段階 2（ADR-048 の追記）：condition_variable・async・future・promise・scoped_lock・std::lock ──
const H2 = '#include <iostream>\n#include <thread>\n#include <mutex>\n#include <condition_variable>\n#include <future>\n#include <vector>\n#include <string>\nusing namespace std;\n';
const run2 = (body) => runC(H2 + body, { lang: 'cpp' });
function fail2(body) {
  try { run2(body); } catch (e) { const c = e.cause ?? e; return { message: c.message, english: c.english, kind: c.kind, line: c.loc?.line, stdout: e.stdout ? Buffer.from(e.stdout).toString() : '' }; }
  assert.fail('エラーにならなかった');
}
/** 値の見せ方（画面と同じ文字列）。場面 ev の変数 name（内側のスコープから大域まで探す） */
const literalOf = (v) => makeValueModel('nullptr').literal(v);
const varOf = (ev, name) => ev.env.find(sc => name in sc)?.[name];

test('段階 2 ★7：notify_one は待ち始めた順に起こす', () => {
  const r = run2('mutex m;\ncondition_variable cv;\nint turn = 0;\nvoid w(int id) {\n    unique_lock<mutex> lk(m);\n    cv.wait(lk);\n    cout << id << endl;\n}\nint main() {\n    vector<thread> ts;\n    for (int i = 0; i < 3; i++) ts.emplace_back(w, i);\n    this_thread::sleep_for(10ms);\n    for (int i = 0; i < 3; i++) { cv.notify_one(); this_thread::sleep_for(1ms); }\n    for (auto &t : ts) t.join();\n    return 0;\n}\n');
  assert.equal(out(r), '0\n1\n2\n');
});

test('段階 2 ★8：notify のない wait は起きない（偽りの目覚めはない）ので、起こす人がいなければデッドロックとして説明する', () => {
  const e = fail2('mutex m;\ncondition_variable cv;\nint main() {\n    thread t([] {\n        unique_lock<mutex> lk(m);\n        cv.wait(lk);\n    });\n    t.join();\n    return 0;\n}\n');
  assert.equal(e.kind, 'deadlock');
  assert.match(e.message, /thread 1 \(t\) は cv の notify を待っています/);
  assert.match(e.english, /thread 1 \(t\) is waiting for notify cv/);
});

test('段階 2：値の入らない promise の future を get で待つと、デッドロックとして説明する', () => {
  const e = fail2('int main() {\n    promise<int> p;\n    future<int> f = p.get_future();\n    cout << f.get() << endl;\n    return 0;\n}\n');
  assert.equal(e.kind, 'deadlock');
  assert.match(e.message, /main は future f の結果（promise の set_value）を待っています/);
});

test('段階 2：async の結果を待っている間の待ちの説明は、タスクのスレッドの名前を添える', () => {
  const e = fail2('mutex m;\nint main() {\n    m.lock();\n    auto f = async([] { lock_guard<mutex> g(m); return 1; });\n    f.get();\n    return 0;\n}\n');
  assert.equal(e.kind, 'deadlock');
  assert.match(e.message, /main は future f の結果（thread 1 \(f\) の終わり）を待っています/);
  assert.match(e.message, /thread 1 \(f\) は mutex m を待っています/);
});

test('段階 2：lock していない unique_lock で wait を呼ぶと、未定義動作として止まる', () => {
  const e = fail2('mutex m;\ncondition_variable cv;\nint main() {\n    unique_lock<mutex> lk(m, defer_lock);\n    cv.wait(lk);\n    return 0;\n}\n');
  assert.equal(e.kind, 'other');
  assert.equal(e.line, 13);
  assert.match(e.message, /lk は mutex を持っていません/);
});

test('段階 2 ★10：future・promise の誤りは std::future_error（what() は libstdc++ と同じ）。捕まえなければ terminate', () => {
  const cases = [
    ['auto f = async([] { return 1; });\n    f.get();\n    f.get();', 'No associated state'],
    ['promise<int> p;\n    auto f = p.get_future();\n    auto g = p.get_future();', 'Future already retrieved'],
    ['promise<int> p;\n    p.set_value(1);\n    p.set_value(2);', 'Promise already satisfied'],
    ['future<int> f;\n    f.wait();', 'No associated state'],
  ];
  for (const [body, what] of cases) {
    const e = fail2(`int main() {\n    ${body}\n    return 0;\n}\n`);
    assert.equal(e.kind, 'uncaught');
    assert.equal(e.english, `terminate called after throwing an instance of 'std::future_error'\n  what():  std::future_error: ${what}`);
  }
});

test('段階 2 ★10：段階 1 の join・unique_lock の誤りも std::system_error になり、catch で捕まえられる', () => {
  const r = run2('mutex m;\nint main() {\n    thread t;\n    try { t.join(); } catch (const system_error &e) { cout << e.what() << endl; }\n    unique_lock<mutex> lk(m);\n    try { lk.lock(); } catch (const exception &e) { cout << e.what() << endl; }\n    lk.unlock();\n    try { lk.unlock(); } catch (const system_error &e) { cout << e.what() << endl; }\n    return 0;\n}\n');
  assert.equal(out(r), 'Invalid argument\nResource deadlock avoided\nOperation not permitted\n');
  const e = fail2('int main() {\n    thread t;\n    t.join();\n    return 0;\n}\n');
  assert.equal(e.kind, 'uncaught');
  assert.match(e.message, /t\.join\(\) はできません/);
});

test('段階 2 ★9：launch::deferred はスレッドを作らず、get を呼んだ所で動く。起動の仕方を書かなければスレッドを作る', () => {
  const r = run2('int f() { cout << "task" << endl; return 1; }\nint main() {\n    auto d = async(launch::deferred, f);\n    cout << "before" << endl;\n    d.get();\n    auto a = async(f);\n    cout << "main" << endl;\n    a.get();\n    return 0;\n}\n');
  assert.equal(out(r), 'before\ntask\nmain\ntask\n');
  const names = r.trace.at(-1).flows.map(x => x.name);
  assert.deepEqual(names, ['main', 'thread 1 (a)']);
});

test('段階 2：async の future は寿命の終わりでタスクを待つ。受け取らない async(f); はその文の終わりで待つ', () => {
  const r = run2('void f(int x) { this_thread::sleep_for(5ms); cout << "task " << x << endl; }\nint main() {\n    {\n        auto a = async(f, 1);\n    }\n    cout << "after block" << endl;\n    async(f, 2);\n    cout << "after statement" << endl;\n    future<void> b = async(f, 3);\n    b = async(f, 4);\n    cout << "after assign" << endl;\n    return 0;\n}\n');
  // b = async(f, 4); は、右辺のタスク 4 を作ってから、前のタスク 3 の終わりを待つ（タスク 4 と after assign の順は本物でも決まらない）
  const lines = out(r).split('\n');
  assert.deepEqual(lines.slice(0, 4), ['task 1', 'after block', 'task 2', 'after statement']);
  assert.ok(lines.indexOf('task 3') < lines.indexOf('after assign'));
  assert.ok(lines.includes('task 4'));
});

test('段階 2：async の結果を受け取らない文には、g++ と同じ注意（-Wunused-result）', async () => {
  const { collectNotices } = await import('../src/engine/notices.js');
  const { parse } = await import('../src/engine/parse.js');
  const { check } = await import('../src/engine/check.js');
  const ns = collectNotices(check(parse(H2 + 'int f() { return 1; }\nint main() {\n    async(f);\n    auto g = async(f);\n    return g.get();\n}\n', { lang: 'cpp' })));
  assert.deepEqual(ns.map(n => [n.line, n.flag]), [[11, 'unused-result']]);
  assert.match(ns[0].ja, /受け取っていません/);
});

test('段階 2：値の見せ方（condition_variable は待っているスレッド、future・promise は状態、scoped_lock は持つ mutex）', () => {
  const r = run2('mutex a, b;\ncondition_variable cv;\nint main() {\n    promise<int> p;\n    future<int> f = p.get_future();\n    future<int> e;\n    p.set_value(1);\n    scoped_lock lk(a, b);\n    return 0;\n}\n');
  const ev = r.trace.findLast(x => x.loc?.line === 17);   // return の行の場面
  assert.equal(literalOf(varOf(ev, 'p')), 'set');
  assert.equal(literalOf(varOf(ev, 'f')), 'ready');
  assert.equal(literalOf(varOf(ev, 'e')), 'no state');
  assert.equal(literalOf(varOf(ev, 'lk')), 'owns a, b');
  assert.equal(literalOf(varOf(ev, 'cv')), 'no waiters');
});

test('段階 2：cv で待っている間、condition_variable の値は待っているスレッドの名前を見せ、mutex は手放している', () => {
  const r = run2('mutex m;\ncondition_variable cv;\nbool go = false;\nint main() {\n    thread t([] {\n        unique_lock<mutex> lk(m);\n        cv.wait(lk, [] { return go; });\n    });\n    this_thread::sleep_for(5ms);\n    {\n        lock_guard<mutex> g(m);\n        go = true;\n    }\n    cv.notify_one();\n    t.join();\n    return 0;\n}\n');
  const ev = r.trace.find(x => x.loc?.line === 19 && x.flow === 1);   // main の lock_guard の行（取る前）
  assert.equal(literalOf(varOf(ev, 'cv')), 'waiting: thread 1 (t)');
  assert.equal(literalOf(varOf(ev, 'm')), 'unlocked');
});

test('段階 2：scoped_lock・std::lock に同じ mutex を 2 回渡すと、未定義動作として止まる', () => {
  const e = fail2('mutex a;\nint main() {\n    scoped_lock lk(a, a);\n    return 0;\n}\n');
  assert.equal(e.kind, 'other');
  assert.match(e.message, /同じ mutex a を、まとめて lock する所に 2 回渡しました/);
  const e2 = fail2('mutex a, b;\nint main() {\n    unique_lock<mutex> la(a);\n    unique_lock<mutex> lb(b, defer_lock);\n    lock(la, lb);\n    return 0;\n}\n');
  assert.equal(e2.kind, 'uncaught');
  assert.match(e2.english, /Resource deadlock avoided/);
});

test('段階 2：scoped_lock・std::lock は、2 つ目からの mutex がほかのスレッドに取られていても、空くまで待つ', () => {
  const prog = (take) => `mutex a, b;\nint main() {\n    thread t([] {\n        lock_guard<mutex> g(b);\n        this_thread::sleep_for(10ms);\n        cout << "t done" << endl;\n    });\n    this_thread::sleep_for(1ms);\n    {\n        ${take}\n        cout << "main locked" << endl;\n    }\n    t.join();\n    return 0;\n}\n`;
  assert.equal(out(run2(prog('scoped_lock lk(a, b);'))), 't done\nmain locked\n');
  assert.equal(out(run2(prog('scoped_lock<mutex, mutex> lk(a, b);'))), 't done\nmain locked\n');   // 型を書いた形も同じ
  assert.equal(out(run2(prog('unique_lock<mutex> la(a, defer_lock);\n        unique_lock<mutex> lb(b, defer_lock);\n        lock(la, lb);'))), 't done\nmain locked\n');
});

test('段階 2：thread・future を std::move で移すと、元は空になる', () => {
  const r = run2('void w() {}\nint main() {\n    thread t(w);\n    thread u = move(t);\n    cout << t.joinable() << u.joinable() << endl;\n    u.join();\n    auto f = async([] { return 2; });\n    future<int> g = move(f);\n    cout << f.valid() << g.valid() << g.get() << endl;\n    return 0;\n}\n');
  assert.equal(out(r), '01\n012\n');
});

test('段階 2：future_error は <future>、system_error は <system_error>・<iostream>・<future> を含めたときだけ使える（g++ 13 と同じ）', () => {
  const src = (inc, name) => `#include <${inc}>\n#include <thread>\nusing namespace std;\nint main() {\n    try {\n        thread t;\n        t.join();\n    } catch (const ${name} &e) {\n        return 1;\n    }\n    return 0;\n}\n`;
  assert.throws(() => runC(src('mutex', 'future_error'), { lang: 'cpp' }), /future_error/);
  assert.throws(() => runC(src('mutex', 'system_error'), { lang: 'cpp' }), /system_error/);
  assert.throws(() => runC(src('future', 'future_error'), { lang: 'cpp' }), /what\(\): Invalid argument/);   // 型は読める（join の誤りは system_error なので捕まらない）
  assert.equal(runC(src('system_error', 'system_error'), { lang: 'cpp' }).exitCode, 1);
});

test('段階 2：async のタスク・set_value の書き込みは、get のあとなら読んでもデータ競合でない（get が同期になる）', () => {
  const r = run2('int x = 0;\nint y = 0;\nint main() {\n    auto f = async([] { x = 5; });\n    f.get();\n    cout << x << endl;\n    promise<void> p;\n    auto g = p.get_future();\n    thread t([&p] { y = 7; p.set_value(); });\n    g.get();\n    cout << y << endl;\n    t.join();\n    return 0;\n}\n');
  assert.equal(out(r), '5\n7\n');
});
