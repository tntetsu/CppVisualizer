/**
 * race.test.js — データ競合（ADR-048 ★2 案 a）を、本物の ThreadSanitizer（g++・gcc -fsanitize=thread）と比べる
 *
 * C・C++ では、同期のない読み書きの組（データ競合）は未定義動作なので、エンジンは止めて説明する。
 * TSan が最初に知らせる組（今の読み書きの行と種類、先の読み書きの行と種類、グローバル変数ならその名前）と、
 * エンジンが止めた所が同じことを確かめる。TSan は、たまたま時間が重ならなかった組も「先に起きた」の関係で見つける。
 * エンジンも同じくベクトル時計で見るので、本物の動く順によらず同じ組を知らせる（題材は、どちらのスレッドが先に動いても
 * 同じ組になるものにする）。また、競合のない題材（tests/cpp-cases の 58〜60 など、段階 3 の C は tests/cases の 28〜32）は、TSan もエンジンも何も言わないことを確かめる。
 * 本物の結果は tests/.cache/ に残る（gcc-oracle.js）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runGcc, runGpp } from './tools/gcc-oracle.js';
import { runC } from '../src/engine/c-debugger.js';
import { messageToEnglish } from '../src/engine/messages-en.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const TSAN = { flags: ['-fsanitize=thread'] };

/** TSan の最初の知らせ：{ write, line, prevWrite, prevLine, name }（グローバル変数でなければ name は null） */
function tsanReport(src, lang = 'cpp') {
  const r = (lang === 'c' ? runGcc : runGpp)(src, '', TSAN);
  assert.equal(r.compileError, null, `本物がコンパイルできない：${r.compileError}`);
  const block = r.stderr.split('WARNING: ThreadSanitizer: data race')[1]?.split('SUMMARY')[0];
  if (!block) return null;
  const cur = block.match(/(Read|Write) of size \d+ at \S+ by (?:main )?thread[^\n]*\n\s+#0 [^\n]*main\.cp?p?:(\d+)/);
  const prev = block.match(/Previous (read|write) of size \d+ at \S+ by (?:main )?thread[^\n]*\n\s+#0 [^\n]*main\.cp?p?:(\d+)/);
  const loc = block.match(/Location is global '([^'<]+)'/);   // スタックの変数は「Location is stack of main thread.」（名前は言わない）
  return { write: cur[1] === 'Write', line: Number(cur[2]), prevWrite: prev[1] === 'write', prevLine: Number(prev[2]), name: loc?.[1] ?? null };
}

/** エンジンが止めたデータ競合（止まらなければ null） */
function engineReport(src, lang = 'cpp') {
  let err = null;
  try { runC(src, { lang }); } catch (e) { err = e; }
  if (!err) return null;
  const c = err.cause ?? err;
  assert.equal(c.kind, 'data-race', `データ競合でない誤り：${err.message}`);
  const en = messageToEnglish(c.message);
  const m = en.match(/data race on '([^']+)' \((read|write) by [^,]+, previous (read|write) by .* at line (\d+)\)/);
  assert.ok(m, `英語の文面が読めない：${en}`);
  return { write: m[2] === 'write', line: c.loc.line, prevWrite: m[3] === 'write', prevLine: Number(m[4]), name: m[1] };
}

/**
 * エンジンの止めた所と TSan の最初の知らせが、同じ組の読み書きか。本物では、どちらのスレッドが先に動くかが実行ごとに変わり、
 * 先に動いた側が「先の読み書き」になる（CI で入れ替わって落ちた。run 49300957030）。エンジンはいつも作った順に動かすので、
 * 今と先が入れ替わった組も同じ組として認める。配列の要素・構造体のフィールドは、TSan は変数の名前（a）だけを言う
 */
function assertSameRace(mine, real) {
  const m = { ...mine, name: real.name === null ? null : mine.name.replace(/[[.].*$/, '') };
  if (real.line === m.prevLine && real.prevLine === m.line && real.line !== real.prevLine) {
    // 行が入れ替わったとき、読み書きの種類は入れ替わることも、そのままのこともある（x += 1 のような読んで書く行では、
    // 後から動いたスレッドの最初の読み出しが知らされる。CI の run 49303398373）
    const kinds = [[m.prevWrite, m.write], [m.write, m.prevWrite]];
    assert.ok(kinds.some(([w, pw]) => real.write === w && real.prevWrite === pw), `読み書きの種類が違う：${JSON.stringify({ mine: m, real })}`);
    assert.equal(real.name, m.name);
  } else assert.deepEqual(m, real);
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
    assertSameRace(mine, real);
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

// 段階 3（ADR-048 の追記）：C の pthread も、gcc -fsanitize=thread と同じ所で止める
const CHEAD = '#include <stdio.h>\n#include <pthread.h>\n';
const cCases = [
  ['C：グローバル変数の count++ を 2 つのスレッドで', `${CHEAD}
int count = 0;

void *work(void *arg) {
    (void)arg;
    for (int i = 0; i < 3; i++) {
        count++;
    }
    return NULL;
}

int main(void) {
    pthread_t a, b;
    pthread_create(&a, NULL, work, NULL);
    pthread_create(&b, NULL, work, NULL);
    pthread_join(a, NULL);
    pthread_join(b, NULL);
    printf("%d\\n", count);
    return 0;
}
`],
  ['C：ポインタで渡した構造体のフィールド（スタックの変数）', `${CHEAD}
struct acc {
    int n;
};

void *add(void *arg) {
    struct acc *p = arg;
    p->n += 1;
    return NULL;
}

int main(void) {
    struct acc a = {0};
    pthread_t t1, t2;
    pthread_create(&t1, NULL, add, &a);
    pthread_create(&t2, NULL, add, &a);
    pthread_join(t1, NULL);
    pthread_join(t2, NULL);
    printf("%d\\n", a.n);
    return 0;
}
`],
  ['C：片方のスレッドだけが mutex で守る', `${CHEAD}
int balance = 100;
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;

void *safe(void *arg) {
    (void)arg;
    pthread_mutex_lock(&m);
    balance -= 10;
    pthread_mutex_unlock(&m);
    return NULL;
}

void *unsafe(void *arg) {
    (void)arg;
    balance += 5;
    return NULL;
}

int main(void) {
    pthread_t a, b;
    pthread_create(&a, NULL, safe, NULL);
    pthread_create(&b, NULL, unsafe, NULL);
    pthread_join(a, NULL);
    pthread_join(b, NULL);
    printf("%d\\n", balance);
    return 0;
}
`],
];

for (const [name, src] of cCases) {
  test(`ADR-048 段階 3：データ競合を TSan と同じ所で止める：${name}`, () => {
    const real = tsanReport(src, 'c');
    assert.ok(real, 'TSan が知らせない');
    const mine = engineReport(src, 'c');
    assert.ok(mine, 'エンジンが止まらない');
    assertSameRace(mine, real);
  });
}

for (const f of ['28_pthread_mutex.c', '29_pthread_cond.c', '30_stdatomic.c', '31_pthread_sleep.c', '32_pthread_broadcast_anyorder.c']) {
  test(`ADR-048 段階 3：競合のない C の題材は、TSan もエンジンも何も言わない：${f}`, () => {
    const src = readFileSync(join(ROOT, 'tests/cases', f), 'utf8');
    assert.equal(tsanReport(src, 'c'), null);
    assert.equal(engineReport(src, 'c'), null);
  });
}
