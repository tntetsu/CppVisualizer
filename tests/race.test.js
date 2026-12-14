/**
 * race.test.js — データ競合（ADR-048 ★2 案 a）を、本物の ThreadSanitizer（g++ -fsanitize=thread）と比べる
 *
 * C++ では、同期のない読み書きの組（データ競合）は未定義動作なので、エンジンは止めて説明する。
 * TSan が最初に知らせる組（今の読み書きの行と種類、先の読み書きの行と種類、グローバル変数ならその名前）と、
 * エンジンが止めた所が同じことを確かめる。TSan は、たまたま時間が重ならなかった組も「先に起きた」の関係で見つける。
 * エンジンも同じくベクトル時計で見るので、本物の動く順によらず同じ組を知らせる（題材は、どちらのスレッドが先に動いても
 * 同じ組になるものにする）。また、競合のない題材（tests/cpp-cases の 58〜60）は、TSan もエンジンも何も言わないことを確かめる。
 * 本物の結果は tests/.cache/ に残る（gcc-oracle.js）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';
import { messageToEnglish } from '../src/engine/messages-en.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const TSAN = { flags: ['-fsanitize=thread'] };

/** TSan の最初の知らせ：{ write, line, prevWrite, prevLine, name }（グローバル変数でなければ name は null） */
function tsanReport(src) {
  const r = runGpp(src, '', TSAN);
  assert.equal(r.compileError, null, `g++ がコンパイルできない：${r.compileError}`);
  const block = r.stderr.split('WARNING: ThreadSanitizer: data race')[1]?.split('SUMMARY')[0];
  if (!block) return null;
  const cur = block.match(/(Read|Write) of size \d+ at \S+ by (?:main )?thread[^\n]*\n\s+#0 [^\n]*main\.cpp:(\d+)/);
  const prev = block.match(/Previous (read|write) of size \d+ at \S+ by (?:main )?thread[^\n]*\n\s+#0 [^\n]*main\.cpp:(\d+)/);
  const loc = block.match(/Location is global '([^'<]+)'/);   // スタックの変数は「Location is stack of main thread.」（名前は言わない）
  return { write: cur[1] === 'Write', line: Number(cur[2]), prevWrite: prev[1] === 'write', prevLine: Number(prev[2]), name: loc?.[1] ?? null };
}

/** エンジンが止めたデータ競合（止まらなければ null） */
function engineReport(src) {
  let err = null;
  try { runC(src, { lang: 'cpp' }); } catch (e) { err = e; }
  if (!err) return null;
  const c = err.cause ?? err;
  assert.equal(c.kind, 'data-race', `データ競合でない誤り：${err.message}`);
  const en = messageToEnglish(c.message);
  const m = en.match(/data race on '([^']+)' \((read|write) by [^,]+, previous (read|write) by .* at line (\d+)\)/);
  assert.ok(m, `英語の文面が読めない：${en}`);
  return { write: m[2] === 'write', line: c.loc.line, prevWrite: m[3] === 'write', prevLine: Number(m[4]), name: m[1] };
}

const HEAD = '#include <iostream>\n#include <thread>\n#include <mutex>\nusing namespace std;\n';

const cases = [
  ['ADR-048 の数え上げ（グローバル変数の count++ を 2 つのスレッドで）', `${HEAD}
int count = 0;

void work() {
    for (int i = 0; i < 3; i++) {
        count++;
    }
}

int main() {
    thread a(work);
    thread b(work);
    a.join();
    b.join();
    cout << count << endl;
    return 0;
}
`],
  ['参照でキャプチャしたローカル変数（スタックの変数）', `${HEAD}
int main() {
    int sum = 0;
    thread a([&sum] {
        sum += 1;
    });
    thread b([&sum] {
        sum += 2;
    });
    a.join();
    b.join();
    cout << sum << endl;
    return 0;
}
`],
  ['片方のスレッドだけが mutex で守る', `${HEAD}
int count = 0;
mutex m;

void locked() {
    lock_guard<mutex> g(m);
    count++;
}

void unlocked() {
    count++;
}

int main() {
    thread a(locked);
    thread b(unlocked);
    a.join();
    b.join();
    return 0;
}
`],
  ['スレッドが書き、main が join の前に読む（main は sleep_for で待つ）', `${HEAD}
int x = 0;

void writer() {
    x = 5;
}

int main() {
    thread t(writer);
    this_thread::sleep_for(chrono::milliseconds(50));
    cout << x << endl;
    t.join();
    return 0;
}
`],
  // 段階 2（ADR-048 の追記）：async のタスクの書き込みは、get のあとでないと見てはいけない
  ['async のタスクが書き、main が get の前に読む', `#include <future>\n${HEAD}
int x = 0;

int main() {
    auto f = async([] { x = 5; });
    this_thread::sleep_for(chrono::milliseconds(50));
    cout << x << endl;
    f.get();
    return 0;
}
`],
  ['配列の同じ要素', `${HEAD}
int a[2];

void inc() {
    a[1] = a[1] + 1;
}

int main() {
    thread t1(inc);
    thread t2(inc);
    t1.join();
    t2.join();
    return 0;
}
`],
];

for (const [name, src] of cases) {
  test(`ADR-048：データ競合を TSan と同じ所で止める：${name}`, () => {
    const real = tsanReport(src);
    assert.ok(real, 'TSan が知らせない');
    const mine = engineReport(src);
    assert.ok(mine, 'エンジンが止まらない');
    // 配列の要素・構造体のフィールドは、TSan は変数の名前（a）だけを言う
    assert.deepEqual({ ...mine, name: real.name === null ? null : mine.name.replace(/[[.].*$/, '') }, real);
  });
}

for (const f of ['58_threads.cpp', '59_mutex_atomic.cpp', '60_threads_sleep_anyorder.cpp',
  '61_condvar_queue.cpp', '62_async_future.cpp', '63_promise.cpp', '64_scoped_lock.cpp', '65_notify_all_anyorder.cpp']) {   // 61〜65 は段階 2
  test(`ADR-048：競合のない題材は、TSan もエンジンも何も言わない：${f}`, () => {
    const src = readFileSync(join(ROOT, 'tests/cpp-cases', f), 'utf8');
    assert.equal(tsanReport(src), null);
    assert.equal(engineReport(src), null);
  });
}
