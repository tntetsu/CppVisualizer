# ADR-048: スレッド（扱う範囲と見せ方）

- ステータス: 採用（2026-12-14。田中さんが ★1〜★6 を勧める案（案 a）のとおりに決めた。同じ日に段階 1 を作った。段階 2 は、追記の ★7〜★10 を同じ日に案 a で決めて、作った。段階 3 は、追記の ★11〜★14 を同じ日に案 a で決めて、作った）
- 日付: 2026-12-14
- 台帳: XR-053（スレッドを Java・Python・C++ にも足すかを決める。Go・Rust・Java は動く）

## 背景

いまは `#include <thread>` が「まだ対応していません」で止まる（`docs/library.md` の Known Limitations）。C++ のスレッド（`std::thread`・`std::mutex`・`std::atomic`）は、授業でときどき、開発でよく使う（2026-12-12 の田中さんの方針で、開発でよく使うものも扱う側に数える）。C の `pthread` も、Linux の開発でよく使う。

共通コアと画面は、実行の流れを複数持って描ける（共通コアの `FlowRecorder`：`addFlow`・`updateFlow`・`switchFlow`）。Go（ADR-009）・Rust（ADR-019・022）・Java（ADR-023）が同じ口に乗っている。画面の文言の差し替え（言語プロファイルの `messages`）も、いま参照している画面のタグ `multilang-2026.12.12` にある。**画面と共通コアは変えない見込み**。

**評価器はすでにジェネレーター＋トランポリン**（ADR-016）なので、Java と同じく、スレッドごとに駆動役を持ち、止まる所で切り替えられる。**しくみは JavaVisualizer の `threads.js`（スケジューラー）と `race.js`（ベクトル時計。GoVisualizer から写したもの）を写す**。

### 本物（g++ 13.3、`-std=c++17 -pthread`）で確かめたこと

```cpp
int count = 0, safe = 0;
std::mutex m;
void work() { for (int i = 0; i < 100000; i++) { count++; std::lock_guard<std::mutex> g(m); safe++; } }
// std::thread a(work), b(work); a.join(); b.join();
// 出力：193833 200000（count は毎回変わる。safe は必ず 200000）
```

- **データ競合は未定義動作**（C++ の規格。Java・Go と違い「値が失われる」では済まない）。`-fsanitize=thread`（TSan）は、上のプログラムで `WARNING: ThreadSanitizer: data race` と、読み書きした行（6 行目）と変数（`global 'count'`）を知らせる
- `join()` も `detach()` もしないまま `std::thread` が壊れると、`terminate called without an active exception` で止まる（終わりのコード 134。`main` の出力は、バッファーに残ったものが失われる）
- `main` が終わると、ほかのスレッドが動いていても、プログラム全体が終わる（Java と違う。Go と同じ）
- C の `pthread_create`・`pthread_join` は、glibc 2.34 からは `-pthread` なしでもリンクできる
- スレッドに名前はない（`get_id()` は実行ごとに変わる数）

## 決定（★は田中さんが決める所。案 a を勧める）

### ★1 扱う範囲（段階に分ける）

| 段階 | 扱うもの | 理由 |
|---|---|---|
| 1 | `<thread>`：`std::thread`（関数・ラムダ式・引数は写して渡す・`std::ref`）、`join`・`joinable`・`detach`、`std::this_thread::sleep_for`（`<chrono>` の `milliseconds`・`seconds` と `100ms` の書き方）。`<mutex>`：`mutex` の `lock`・`unlock`・`try_lock`、`lock_guard`、`unique_lock`（作る・壊す・`lock`・`unlock`）。`<atomic>`：`atomic<int>` などの数（`++`・`+=`・`load`・`store`・`fetch_add`・`exchange`）。`vector<thread>` | 授業と開発の定番（作る・待つ・競合と mutex・atomic） |
| 2 | `condition_variable`（`wait`・述語つきの `wait`・`notify_one`・`notify_all`）、`std::async`・`future`（`get`・`wait`）・`promise`、`scoped_lock` | 開発でよく使う。生産者と消費者の題材 |
| 3 | C の `<pthread.h>`：`pthread_create`・`pthread_join`・`pthread_mutex_*`・`pthread_cond_*`（C 版。しくみは段階 1・2 と同じ） | Linux の C の開発でよく使う |
| 扱わない | `memory_order` の指定（弱い順のメモリモデル）、`thread_local`、`shared_mutex`、`jthread`・`stop_token`（C++20）、C11 の `<threads.h>`、`get_id()` の値を出力する | 弱いメモリモデルは、決まった順の実行では再現できない。C++20 の機能は比べる相手の `-std=c++17` にない。`<threads.h>` は使われることが少ない |

- 案 a（勧める）：上の表のとおり、段階 1 → 2 → 3 の順に作る（段階ごとに確かめてコミットし、田中さんに報告する）
- 案 b：段階 3（C の pthread）を作らない

### ★2 データ競合の扱い

既定の「止まる所だけで切り替える」（★3）では `count++` の値は失われない（上の例は 200000 になる）。しかし C++ では、同期のない読み書きの組そのものが未定義動作。

- **案 a（勧める）**：**未定義動作として止める**。ほかの未定義動作（範囲外の添字など）と同じ方針（CLAUDE.md「未定義動作は、まねずに検出して説明する」）。「スレッド thread 1 と thread 2 が、変数 `count` を同期なしで読み書きしました（データ競合。結果が決まりません）。mutex か atomic を使います」。見つけ方は Go・Java と同じベクトル時計で、TSan と同じく「先に起きた」の関係を見る（たまたま時間が重ならなかった組も見つける）。**本物とは、TSan の知らせ（行と変数）と比べる**（UBSan と比べるのと同じ形）
- 案 b：Go・Java と同じく、競合の候補の印（⚠）を付けて続ける（値は失われない。C++ では、未定義動作を黙って通すことになる）

### ★3 切り替える順：止まる所だけ（Go・Rust・Java と同じ）

- 動いているスレッドは、止まる所（相手がまだ終わっていない `join`・`sleep_for`・取れない `mutex`・スレッドの終わり、段階 2 の `wait`・`future::get`）まで動き続ける。`std::thread` を作っても切り替えない。止まったら、動ける列（先入れ先出し）の先頭へ移る。いつも同じ順なので、ステップ実行で戻っても同じ
- `sleep_for` は仮の時計（本当には待たない。全員が止まったら時計を進める）
- 誰も動けない（デッドロック）：本物は止まったまま返らないので、どのスレッドが何を待っているかの説明で終わる
- 案 a（勧める）：上のとおり
- 案 b：式ごとに切り替える設定を足す（画面に設定が要る。本物にない順）

### ★4 流れの見出し（スレッドに名前がない）

- **案 a（勧める）**：`main` と、作った順の `thread 1`・`thread 2`…に、作ったときの変数の名前を添える（`thread 1 (a)`・`thread 2 (ts[0])`）。gdb の `info threads` も作った順の番号（main が 1）なので、番号の付け方は gdb に合わせて `thread 2`・`thread 3` からにするかを実装で決める
- 案 b：番号だけ（`thread 1`・`thread 2`）

### ★5 `detach()` したスレッドと `main` の終わり

本物は、`main` が終わると、`detach()` したスレッドが途中でも終わる（どこまで動くかは実行ごとに変わる）。

- **案 a（勧める）**：本物と同じく、`main` が終わったらそこで終える。止まる所だけで切り替えるので、`main` が止まっている間にだけ動く。終わっていない `detach()` したスレッドがあれば、注意を出す（「detach したスレッド thread 2 は、main が終わったので途中で止まりました」）
- 案 b：`detach()` を扱わない（「まだ対応していません」）

### ★6 組み込みの関数が呼ぶ関数の中で止まる形

`sort` の比べ方・`for_each` などに渡した関数は、入れ子の駆動役で動く（ADR-016・045）ので、その中では止まれない（Java の ★5 と同じ）。

- **案 a（勧める）**：その中で止まる操作（まだ終わっていない `join`・取れない `mutex`・`sleep_for`）をしたら、「組み込みの関数（for_each・sort など）が呼ぶ関数の中では、まだスレッドを止められません（for 文で書き直します）」で止める。止まらずに済む場合は動く。`for (auto &t : ts) t.join();` は for 文なので動く
- 案 b：入れ子の駆動役もスケジューラーに乗せる（範囲が大きい）

## 案のまま進める所

- **見せ方**：止まっているスレッドの変数も描く（言語プロファイル `src/lang/c.js` に `flowLabel`・`flowStacks: true`）。画面の文言は `messages` で「スレッド」「std::thread を作り、まだ動いていない」に差し替える（Java と同じ 3 つのキー）。mutex を待っているスレッドは、状態のビューの待ちの説明に「mutex `m` を待っている（持っているのは thread 1）」と出す（画面は変えない）
- **未定義動作として止めるもの**：データ競合（★2 案 a）、持っていない `mutex` の `unlock`、同じスレッドが同じ `mutex` をもう一度 `lock`、`lock` したまま壊れる `mutex`、`join` できないスレッド（`detach` 済み・`join` 済み）の `join`（本物は `std::system_error` を投げる。例外として投げる）
- **`std::terminate`**：`join`・`detach` をせずに壊れた `std::thread` は、g++ と同じ `terminate called without an active exception` で止める。スレッドの中で捕まえない例外も `terminate`（本物と同じ。プログラム全体が止まる）
- **記録**：`c-debugger.js` の記録を共通コアの `FlowRecorder` に替える。スレッドを使わないプログラムのトレースは変わらない（test:dom で 61 本・4331 件が同じことを確かめる）
- **本物との比べ方**：
  - 出力は、順が同期（`join`・`mutex`・段階 2 の `condition_variable`）で決まる題材は順まで、決まらない題材は名前に `_anyorder` を付けて行を並べ替えて比べる
  - 変数の状態の変化（gdb）：`trace_states.py` をスレッドごとのステップに広げ（`set scheduler-locking step`）、スレッドごとのローカル変数の変化の列を比べる。共有する変数は、割り込みの順で変わるので比べない
  - データ競合（★2 案 a）：`-fsanitize=thread` で動かし、知らせた行と変数をエンジンと比べる（`tests/race.test.js`）
- **インタープリター単体**：段階ごとに版を上げる（0.1.18〜。いつもの手順で、出すのは確認を取ってから）

## 段階 1 で決めたこと・分かったこと（2026-12-14、作りながら）

- **★4 の番号**：`thread 1` は、`main` の次に作ったスレッド（`main` は数えない）。TSan の知らせの `T1`・`T2` と同じ番号になる（gdb の `info threads` は main が 1 なので 1 つずれる。gdb で比べるときは道具の側で直す）。`vector<thread>` の要素は、入れた所で名前が決まる（`thread 2 (ts[0])`）
- **★6 の範囲**：止まれないのは `sort`・`set`・`map`・`priority_queue` の比べ方の関数だけだった。`for_each`・`count_if` などに渡した関数（ADR-045）は同じ駆動役の中で動くので、その中で `mutex` を待っても動く。止まれないときの説明は「sort・set・map・priority_queue の比べ方の関数の中では、まだスレッドを止められません」（「まだ対応していません」の 1 つとして扱う）
- **`join` できないスレッドの `join`・`detach`**：本物は `std::system_error` を投げるが、段階 1 では捕まえられない例外として止める（g++ と同じ `terminate called after throwing an instance of 'std::system_error'`。`catch` で捕まえるのは段階 2 で考える）
- **`t = thread(f)`**：`t` が動いているスレッドを持っていれば、本物と同じく terminate。空の `thread` への代入はよい。`mutex`・`lock_guard` への代入はコンパイルエラー（g++ と同じ文面）、`unique_lock` への代入はまだ
- **クラスのフィールドの `mutex`・`atomic`**：使える。説明には使った式の名前（`c.mu`）を使う。そういうクラスは写せない（g++ と同じ `use of deleted function 'C::C(const C&)'`）
- **時間の型への変換**：`chrono::milliseconds d = 5;`・`int x = d;` は g++ と同じ文面のコンパイルエラー（作るときは `chrono::milliseconds(5)`、数は `d.count()`）
- **`std::this_thread` は `<thread>` だけにある**（g++ 13 では `<mutex>`・`<chrono>` だけだと `'std::this_thread' has not been declared`）。`this_thread::yield`・`get_id`・`chrono::minutes`・`hours` はまだ
- **`lock` したまま壊れる `mutex`**：段階 1 では止めない（本物も多くは何も起きない。段階 2 で考える）
- **まだのもの（「まだ対応していません」）**：`thread` の `std::move`・メンバー関数を渡す `thread t(&A::run, &a)`（ラムダ式で包めば動く）・`thread::hardware_concurrency`・`this_thread::get_id`・`atomic<double>`・`unique_lock` の 2 つ目の引数（`defer_lock` など）・`scoped_lock`・`recursive_mutex`・`timed_mutex`・`<condition_variable>`（段階 2）
- **gdb との比べ方**（2026-12-14 の追記）：`tests/tools/trace_states.py` に、`#include <thread>` のある題材だけの進め方を足した。`set scheduler-locking step`（step の間は今のスレッドだけが動く）と `set step-mode on`（行の情報のない join・lock をまたがずに入口で止まる）で 1 行ずつ進め、ライブラリの中に入ったら、finish の代わりに、戻り先にそのスレッドだけの一時的なブレークポイントを置いて continue する（待つ相手のスレッドが動けるように。インライン展開された関数は戻り先が今の場所なので step で抜ける）。変化は「T番号|関数名:変数名=値」とスレッドごとに分け（gdb の番号は main が 1、あとは作った順で、エンジンの流れの番号と同じ）、スレッドごとの列を比べる（スレッドをまたいだ順は本物とエンジンで違うので比べない）。thread・mutex・lock と `vector<thread>` は両方とも比べず、`atomic<int>` は中の値で比べる。題材 58〜60・サンプル 45・46 のすべてで同じ（`tests/line-state.test.js`）
- **Python で作るときに使えること**：記録は共通コアの `FlowRecorder` を土台にすれば、スレッドを使わないプログラムのトレースは変わらない（145 本で確かめた）。スケジューラー（`threads.js`）は、止まる所で `yield* rt.threads.join(…)` のように呼び、`PAUSE` で駆動役に戻るだけで、評価器の形は変えなくてよい。止まる所が入れ子の駆動役（比べ方の関数）の中だと戻れないので、そこだけは「まだ対応していません」にする

## 利用者に見える例（tests/adr-examples.test.js の ADR-048 例 1〜5）

例 1：次のプログラムは `1`・`2` を書く。流れのビューの見出しは `main`・`thread 1 (a)`・`thread 2 (b)`。`thread a(w, 1);` の行では `a` はまだ動かず、`main` が `a.join()` で止まったときに `a` が動く。

```cpp
#include <iostream>
#include <thread>
using namespace std;
void w(int k) { cout << k << endl; }
int main() {
    thread a(w, 1);
    thread b(w, 2);
    a.join();
    b.join();
    return 0;
}
```

例 2：2 つのスレッドが、`mutex` も `atomic` も使わずに同じ変数 `count` を `count++` すると、`count++` の行で「データ競合」で止まる（本物の TSan と同じ行）。`lock_guard<mutex> g(m);` で守るか、`atomic<int> count(0);` にすると最後まで動き、`2000` を書く。

```cpp
#include <iostream>
#include <thread>
using namespace std;
int count = 0;
void add() { for (int i = 0; i < 1000; i++) count++; }
int main() {
    thread a(add), b(add);
    a.join();
    b.join();
    cout << count << endl;
    return 0;
}
```

例 3：`thread t(w);` のあと `join()` も `detach()` もせずに `main` を終えると、`main` の終わりで「join も detach もしないまま、変数 t の寿命が終わりました」で止まる（本物は `terminate called without an active exception`）。

例 4：`t.detach();` したスレッドが `sleep_for` で待っている間に `main` が終わると、スレッドの残りは動かず、コンソールに「detach したスレッド thread 1 (t) は、main が終わったので途中で止まりました」と出る。

例 5：`sort` の比べ方の関数の中で、ほかのスレッドが持っている `mutex` を待つと「sort・set・map・priority_queue の比べ方の関数の中では、まだスレッドを止められません」で止まる。同じことを `for_each` に渡した関数の中でするのは動く。

## 影響（段階 1）

- 新しく：`src/engine/threads.js`（Java の写し）・`src/engine/race.js`（同じ）
- `src/engine/interpreter.js`：`std::thread`・`mutex`・`atomic` の呼び出し、止まる所での合図
- `src/engine/check.js`・`parse.js`：`<thread>`・`<mutex>`・`<atomic>`・`<chrono>` を使える側に、型と誤り（g++ と同じ文面）
- `src/engine/c-debugger.js`：`FlowRecorder`
- `src/lang/c.js`：`flowLabel`・`flowStacks`・`messages`
- テスト：題材（g++・gdb はスレッドごと）、`tests/race.test.js`（TSan）、`tests/threads.test.js`（terminate・デッドロック・二重 lock・流れの記録など、本物と比べられないもの）、compile-errors・unsupported、ADR-048 例 1〜5（直す前で落ちることを確かめた）、わざと壊す確認（mutation）
- サンプル：2 つのスレッドの `join`・`mutex` と `atomic` の数え上げ
- 文書：library.md 日英・README 日英・C++ マニュアル日英・開発計画・反映済みの印

## 追記：段階 2 の設計（2026-12-14。田中さんが ★7〜★10 を案 a で決めた）

範囲は ★1 の表の段階 2（`condition_variable`・`std::async`・`future`・`promise`・`scoped_lock`）。しくみは段階 1 のスケジューラー（止まる所だけで切り替え、列は先入れ先出し）にそのまま足す。新しい止まる所は、`cv.wait`・`future::get`・`future::wait`・取れない `scoped_lock`。

### 本物（g++ 13.3・glibc）で確かめたこと

- `std::async(f)`（起動の仕方を書かない）は、libstdc++ では新しいスレッドで動く（`launch::async` と同じ）。`launch::deferred` は、`get()`・`wait()` を呼んだスレッドで、その時に動く
- `async` が返した `future` は、寿命が終わる所で結果を待つ（`{ auto f = async(…); }` の `}` で待つ）。受け取らない `async(…);` は一時的な値の `future` がその文の終わりで待つので、実は同期になる（g++ は `-Wunused-result` の警告を出す）
- `get()` を 2 回呼ぶと `std::future_error: No associated state`、値を入れずに `promise` が壊れると `std::future_error: Broken promise`。タスクの中の例外は、`get()` の所で同じ例外として投げ直される（`catch (const runtime_error &e)` で捕まる）
- `notify_one()` は、5 つのスレッドを順に待たせて 5 回起こすと、5 回の実行のすべてで待ち始めた順に起きた（glibc の作り。規格は順を決めていない）。`notify_all()` の後に鍵を取り直す順は、実行のたびに違った（`1 4 3 2 0`・`0 3 1 4 2`・`0 1 2 3 4` など）
- `scoped_lock lk(a, b);` と、ほかのスレッドの `scoped_lock lk(b, a);` を 1000 回ずつ繰り返しても、デッドロックしない（`std::lock` のデッドロックを避ける手順）
- lock していない `unique_lock` で `cv.wait(lk)` を呼ぶと、止まったまま返らない（規格では未定義動作）

### 利用者に見える例（作るときにテストにする）

1. **生産者と消費者**：`cv.wait(lk, [] { return !q.empty(); });` で消費者が止まり、流れのビューの待ちは「`cv` を待っている」。生産者が `q.push(x); cv.notify_one();` すると、消費者は鍵を取り直してから続く（取り直すまでは「mutex `m` を待っている」）
2. **`async` と `future`**：`auto f = async(sum, 1, 100);` で `thread 1 (f)` ができ、`f.get()` で `main` が止まって結果を受け取る。タスクの中の例外は `get()` の所で投げ直される
3. **`promise`**：`promise<int> p; auto f = p.get_future();` を別のスレッドに渡し、`p.set_value(42)` で `f.get()` が返る
4. **`scoped_lock`**：2 つの `mutex` を逆の順に取る 2 つのスレッドも、デッドロックせずに動く

### ★7 `notify_one`・`notify_all` で起きる順（決定：案 a）

- **案 a（勧める）**：待ち始めた順（先入れ先出し。段階 1 の列と同じ規則）。`notify_one` は本物（glibc）でも同じ順だった。`notify_all` の後の本物の順は実行ごとに変わるので、出力の順がそれで決まる題材は名前に `_anyorder` を付けて比べる（Java の ★9 と同じ）
- 案 b：`notify_all` の後だけ、逆の順など別の決まった順にする（本物も決まった順ではないので、写す相手がない）

### ★8 偽りの目覚め（spurious wakeup）（決定：案 a）

`cv.wait(lk)` は、`notify` がなくても起きることが規格で許されている（本物ではまれ）。だから条件は `wait(lk, 述語)` か `while` で確かめるのが正しい書き方。

- **案 a（勧める）**：起こさない（`notify` されたときだけ起きる。何度動かしても同じ）。正しい書き方は、マニュアルとサンプルで `wait(lk, 述語)` を使って見せる
- 案 b：起こさないが、述語を渡さない `wait(lk)` を `while` の外で使っていたら注意を出す（g++ は警告しないので、注意の決まり（ADR-007：gcc が警告するものだけ）の例外になる）
- 案 c：設定で、偽りの目覚めを起こせるようにする（画面に設定が要る）

### ★9 `std::async` の起動の仕方を書かないとき（決定：案 a）

- **案 a（勧める）**：libstdc++ と同じく、新しいスレッドで動かす（見出しは `thread 1 (f)` のように、受け取った変数の名前を添える）。`launch::deferred` は、`get()`・`wait()` を呼んだスレッドの中で、呼び出しとして動く（新しいスレッドを作らない）
- 案 b：いつも `deferred` として動かす（スレッドを作らない。本物の libstdc++ と違う）

### ★10 `future_error`・`system_error` を `catch` で捕まえられるようにするか（決定：案 a）

段階 1 では、`join` できないスレッドの `join` は、捕まえられない誤りとして止めた（本物は `std::system_error` を投げる）。

- **案 a（勧める）**：本物と同じく例外として投げ、`catch (const future_error &e)`・`catch (const system_error &e)`・`catch (const exception &e)` で捕まえられるようにする。`what()` は本物と同じ（`std::future_error: No associated state` など）。捕まえなければ、今と同じく terminate で止まる（段階 1 の `join` のエラーも、同じ形にそろえる）
- 案 b：段階 1 と同じく、捕まえられない誤りとして止める

### 案のまま進める所

- **扱う書き方**：`condition_variable` の `wait(lk)`・`wait(lk, 述語)`・`notify_one`・`notify_all`、`std::async`（関数・ラムダ式と引数。`launch::async`・`launch::deferred`）、`future<T>`・`future<void>` の `get`・`wait`・`valid`、`promise<T>` の `get_future`・`set_value`・`set_exception` は扱わない（例外を作る `make_exception_ptr` が要るので、段階 2 のあとで）、`scoped_lock`（`mutex` 1 つ以上。CTAD の `scoped_lock lk(a, b);` も）
- **段階 1 で「まだ」にしたもののうち、組で使うもの**：`unique_lock` の `defer_lock` と `std::lock(a, b)`（`scoped_lock` の前の書き方で、開発でまだよく見る）、`thread` の `std::move`（`vector<thread>` に入れ直すなど）。`wait_for`・`wait_until`（時間切れ。仮の時計で扱える）は、段階 2 のあとで要るかを決める
- **未定義動作として止めるもの**：lock していない `unique_lock` での `wait`（本物は止まったまま返らない）、ほかのスレッドが lock した `mutex` を `unique_lock` 越しに `wait` すること
- **デッドロック**：誰も `notify` しない `wait`（起こす人がいない）は、段階 1 と同じく、誰が何を待っているかの説明で止める（待ちの説明は「`cv` を待っている」）。`promise` が値を入れないまま、ほかのスレッドがみな待っているときも同じ
- **データ競合**：`notify`→ 起きた `wait`、`set_value` → `get`、タスクの終わり → `get` を、同期として扱う（TSan と同じ）
- **`async` の寿命**：`future` の寿命の終わり（`}`・一時的な値の文の終わり）で、本物と同じくタスクの終わりを待つ。`async(…);` と結果を捨てた文には、g++ と同じ注意（`ignoring return value`）を出す
- **見せ方**：画面の部品は変えない。`future` の値は `ready`・`waiting (thread 1)`・`no state` を、`condition_variable` の値は待っているスレッドの名前の並びを書く
- **本物との比べ方**：段階 1 と同じ（出力・gdb のスレッドごとの変数の状態・TSan）。`notify_all` の後の順で出力が決まる題材は `_anyorder`
- **サンプル**：生産者と消費者（`condition_variable`）を 1 本、`async` と `future` を 1 本足す

## 段階 2 で決めたこと・分かったこと（2026-12-14、作りながら）

- **使える形**：`condition_variable` の `wait(lk)`・`wait(lk, 述語)`・`notify_one`・`notify_all`、`std::async`（関数・ラムダ式・関数へのポインタと引数。`launch::async`・`launch::deferred`）、`future<T>`・`future<void>` の `get`・`wait`・`valid`、`promise<T>` の `get_future`・`set_value`、`scoped_lock`（`mutex` 1 つ以上。`scoped_lock lk(a, b);` の推論も）、`unique_lock` の `defer_lock` と `std::lock(a, b)`、`thread`・`future` の `std::move`（`thread u = move(t);`・`ts.push_back(move(t));`・`thread t(f, move(p));` の `promise`）、`vector<future<int>>`、クラスのフィールドの `condition_variable`
- **ヘッダー**（g++ 13 で確かめた）：`<future>` は `thread`・`mutex`・`condition_variable`・`atomic`・`this_thread`・`scoped_lock`・`std::lock` も含み、`<condition_variable>` は `mutex`・`lock_guard`・`unique_lock`・`defer_lock` を含む（`scoped_lock`・`std::lock`・`atomic` は含まない）。`future_error` は `<future>` だけ、`system_error` は `<system_error>`・`<iostream>`・`<future>`（`<thread>`・`<mutex>` だけでは使えない）。エンジンも同じ（ADR-041 の size_t などの表にも 3 つのヘッダーを足した）
- **★10 の形**：`join` できないスレッドの `join`・`detach` は `std::system_error`（what() は `Invalid argument`）、`unique_lock` の二重の `lock`・持っていない `unlock` は `Resource deadlock avoided`・`Operation not permitted`、`future`・`promise` の誤りは `std::future_error`（`No associated state`・`Future already retrieved`・`Promise already satisfied`・`Broken promise`）。どれも `catch` で捕まえられ、捕まえなければ g++ と同じ terminate の文面で止まる。そのときの日本語の説明には、段階 1 と同じ「なぜできないか」を添える
- **`scoped_lock`・`std::lock` の手順**：libstdc++ の手順（1 つを待って取り、残りは `try_lock`、だめなら手放して取れなかったものから）をそのまま写すと、3 つのスレッドが互いに渡し合って終わらないことがあった。エンジンの `mutex` は、手放すと待っている次のスレッドへすぐ渡す（本物の glibc の `mutex` は渡さない）ためである。そこで「すべて空いていれば一度に取り、空いていないものがあれば、何も持たずに、それが空くまで待ってからやり直す」にした。外から見える結果（デッドロックしない・どの `mutex` も 1 つのスレッドだけが持つ）は同じ。同じ `mutex` を 2 回渡すのは未定義動作として止める
- **`async` の見出しと寿命**：見出しは受け取った変数の名前（`thread 1 (f)`・`thread 2 (fs[0])`）。`future` の寿命の終わり（`}`・`f = async(…)` の前の値・`async(f);` の文の終わり・`vector<future<int>>` の要素）で、本物と同じくタスクの終わりを待つ。`launch::deferred` はスレッドを作らず、`get`・`wait` を呼んだスレッドで、その場で動く
- **受け取らない `async(f);`**：g++ と同じ注意（`-Wunused-result` の `ignoring return value of 'std::future<…> std::async(…)', declared with attribute 'nodiscard'`）。文面は長く引数の型で変わるので、関数の名前・ラムダ式と、数・文字列リテラルの引数の形を g++ と同じにした（`tests/notices.test.js` は、`-Wunused-result` のうち `std::async` の分だけを比べる。`s.at(10);` などの nodiscard はまだ）
- **待ちの説明**：`cv.wait` は「`cv` の notify を待っています」（英語は `waiting for notify cv`）、`future` は「future `f` の結果（`thread 1 (f)` の終わり）を待っています」か「（promise の set_value）を待っています」
- **見せ方**：画面の部品は変えない。`condition_variable` は `no waiters`・`waiting: thread 1 (c)`、`future` は `ready`・`ready (exception)`・`waiting (thread 1)`・`deferred`・`no state`、`promise` は `not set`・`set`・`no state`、`scoped_lock` は `owns a, b`。インタープリター単体の JSON は `{ type: 'condition_variable' | 'future' | 'promise', state }`、`scoped_lock` は `more`（2 つ目からの mutex）
- **未定義動作**：`lock` していない `unique_lock`（`defer_lock` で作って `lock` していないもの・`unlock` したあと）で `wait` を呼ぶと止める
- **まだのもの（「まだ対応していません」）**：`wait_for`・`wait_until`・`shared_future`・`packaged_task`・`condition_variable_any`・`promise` の `set_exception`（`make_exception_ptr` が要る）・`promise` への代入・`try_to_lock`・`adopt_lock`・`future_error`・`system_error` を自分で作ること・参照を返す関数の `async`
- **gdb との比べ方**：`<future>`・`<condition_variable>` を含む題材も、スレッドごとに比べる。ライブラリの中で投げられた例外（`join` の `system_error`・`get` の `future_error`）は、戻り先の一時的なブレークポイントに戻らないので、スレッドなしの進め方と同じく `catch catch` で捕まえた所に止まってから `catch` の本体へ戻る。`condition_variable`・`future`・`promise`・`scoped_lock` と `vector<future<…>>` は両方とも比べない。題材 61〜65・サンプル 47・48 で同じ（`tests/line-state.test.js`）

## 利用者に見える例（段階 2。tests/adr-examples.test.js の ADR-048 段階 2 例 1〜4）

1. **生産者と消費者**：消費者が `cv.wait(lk, [] { return !q.empty(); });` で止まると、流れのビューの待ちは「`cv` の notify を待っている」。生産者が `lock_guard` を持ったまま `cv.notify_one();` すると、消費者は起きるが、鍵を取り直すまでは「mutex `m` を待っている（持っているのは main）」と見える。出力は `got 7`
2. **`async` と `future`**：`auto f = async(sum, 1, 100);` で流れに `thread 1 (f)` が足され、`cout << f.get()` は `5050`。`sum` が投げた `runtime_error("empty")` は、`g.get()` の所で投げ直され、`catch (const runtime_error &e)` で捕まる
3. **`promise`**：`promise<int> p; auto f = p.get_future();` の `f` を別のスレッドが `get` で待ち、`main` が `p.set_value(42);` すると、そのスレッドが `42` を出す
4. **`scoped_lock`**：`a`・`b` の順と `b`・`a` の順で取る 2 つのスレッドは、`lock_guard` を 2 つ並べるとデッドロックで止まるが、`scoped_lock lk(a, b);`・`scoped_lock lk(b, a);` なら最後まで動く

## 影響（段階 2）

- `src/engine/threads.js`：`cvWait`・`notify`・`futureWait`・`futureSet`・`lockAll`
- `src/engine/interpreter.js`：`async`・`future`・`promise`・`condition_variable`・`scoped_lock`・`std::lock`・`defer_lock`・移す（move）・寿命の終わり、段階 1 の誤りを `system_error` に
- `src/engine/check.js`・`parse.js`・`types.js`：型・ヘッダー・誤り（g++ と同じ文面）・受け取らない `async` の注意
- `src/engine/memory.js`・`src/lang/c.js`・`src/lib/to-json.js`：値と見せ方
- テスト：題材 61〜65（g++・gdb はスレッドごと・TSan）、`tests/race.test.js` に 1 件、`tests/threads.test.js` に 15 件、compile-errors 12 本、unsupported（動くようになった 3 本を外し、まだの 7 本を足した）、ADR-048 段階 2 例 1〜4（直す前で落ちることを確かめた）、わざと壊す確認（mutation）
- サンプル：生産者と消費者（`condition_variable`）・`async` と `future`
- 文書：library.md 日英・README 日英・C++ マニュアル日英・開発計画・台帳 XR-053

## 追記：段階 3 の設計（2026-12-14。田中さんが ★11〜★14 を案 a で決めた）

範囲は ★1 の表の段階 3（C の `<pthread.h>`）。しくみは段階 1・2 のスケジューラー（止まる所だけで切り替え、列は先入れ先出し）・データ競合の見つけ方（ベクトル時計）・流れの記録をそのまま使い、C の関数の形（`pthread_create(&t, NULL, f, arg)` のように、ポインタで渡してエラーの番号を返す）をそれに当てる。

### 本物（gcc 13.3・glibc 2.39、`-std=c17 -pedantic`）で確かめたこと

- `pthread_create`・`pthread_join`・`pthread_mutex_*`・`pthread_cond_*` は、`-std=c17` のままで使え、`-pthread` なしでもリンクできる。引数と戻り値は `void *` で、数を渡すときは `(void *)(intptr_t)1`・`(int)(intptr_t)ret` と書く
- `join` しないまま `main` が終わると、ほかのスレッドが途中でも、プログラム全体が終わる（`usleep` してから `printf` するスレッドの出力は出ず、終わりのコードは 0。C++ と違い terminate しない）
- 本物が黙って続けるもの（POSIX では未定義動作）：`detach` したスレッドの `pthread_join` は 22（`Invalid argument`）、2 回目の `pthread_join` は 3（`No such process`）を返して続く。持っていない mutex の `pthread_mutex_unlock` は 0 を返す
- 決まった答えのあるもの：取られている mutex の `pthread_mutex_trylock` は 16（`EBUSY`）を返す
- `for (int i = 0; i < 3; i++) pthread_create(&ts[i], NULL, work, &i);` は、TSan が「main の `i++`（10 行目）と thread T1 の `*(int *)arg`（4 行目）のデータ競合」を知らせる（定番の誤り）
- `<stdatomic.h>` の `atomic_int n; n++;`・`_Atomic int k; atomic_fetch_add(&k, 2);` は `-std=c17 -pedantic` で通り、TSan も黙る
- `pthread_cond_wait`・`pthread_cond_signal` を使う定番の書き方は、そのまま動く（TSan も黙る）
- **`usleep` は、`-std=c17` では宣言されない**（`#define _DEFAULT_SOURCE` を最初に書いたときだけ使える。書かなければ gcc 13 は `implicit declaration of function 'usleep'` の警告、gcc 14 はエラー）。`sleep`（秒）は `<unistd.h>` だけで使える

### 利用者に見える例（作るときにテストにする）

1. **作って待つ**：`pthread_create(&a, NULL, work, (void *)(intptr_t)1);` で `thread 1 (a)` ができ、`pthread_join(a, &ret);` で `main` が止まり、`ret` にスレッドが返した値が入る
2. **mutex**：`pthread_mutex_lock(&m); count++; pthread_mutex_unlock(&m);` の 2 つのスレッドは、データ競合にならず `count` が 200000 になる。mutex を外すと、C++ と同じくデータ競合として止まる
3. **ループの変数のアドレスを渡す誤り**：上の `&i` のプログラムは、データ競合か、寿命の終わった変数の読み出しとして止まる（作って確かめた結果、寿命の終わった変数の読み出し。「段階 3 で決めたこと」。本物の TSan はデータ競合）
4. **条件変数**：`while (!ready) pthread_cond_wait(&cv, &m);` で止まり、ほかのスレッドの `pthread_cond_signal(&cv);` で起きる

### ★11 `join` しないまま `main` が終わるスレッド（決定：案 a）

C には C++ の terminate がない。本物は、動いているスレッドを途中で打ち切って終わる。

- **案 a（勧める）**：本物と同じく、`main` が終わったらそこで終える。途中で打ち切ったスレッドには、段階 1 の `detach` と同じ注意を出す（「thread 1 (t) は、main が終わったので途中で止まりました。pthread_join で待ちます」）。終わっていても `join` も `detach` もしていないスレッドには、解放し忘れた箱（Phase 3）と同じく、片付け忘れの注意を出す
- 案 b：途中で打ち切ったスレッドにだけ注意を出す（終わったスレッドの `join` し忘れは黙る）

### ★12 スレッドを待たせる関数（`sleep`・`usleep`）（決定：案 a）

- **案 a（勧める）**：`sleep`（秒）と、`#define _DEFAULT_SOURCE` を書いたときの `usleep`（マイクロ秒）を、段階 1 と同じ仮の時計で扱う。書かずに `usleep` を使ったら、gcc 14 と同じエラーで止め、「`#define _DEFAULT_SOURCE` を最初に書くか、`sleep` を使います」と説明する。`nanosleep`（`struct timespec` が要る）はまだ
- 案 b：`sleep` だけ（`usleep` は「まだ対応していません」）

### ★13 C の atomic（`<stdatomic.h>`）（決定：案 a）

★1 の表の段階 3 には入っていない。C++ の `atomic<int>` に当たるもので、C の開発でときどき使う（2026-12-12 の方針で扱う側に数える）。

- **案 a（勧める）**：段階 1 の `atomic<int>` と同じ範囲を扱う。`atomic_int`・`atomic_bool`・`_Atomic int` などの数と、`++`・`--`・`+=`・`-=`・`atomic_load`・`atomic_store`・`atomic_fetch_add`・`atomic_fetch_sub`・`atomic_exchange`（`memory_order` を指定する `_explicit` の関数は、段階 1 と同じく扱わない）
- 案 b：扱わない（★1 の表の「扱わない」に足す）

### ★14 本物がエラーの番号を返して続ける誤り（決定：案 a）

`detach` したスレッドの `join`・2 回目の `join`・持っていない mutex の `unlock`・lock したままの `pthread_mutex_destroy` は、POSIX では未定義動作。glibc は番号（22・3・0 など）を返して続く。

- **案 a（勧める）**：ほかの未定義動作と同じく、止めて説明する（C++ の段階 1 と同じ誤りを同じ言葉で説明する。C++ では例外として投げたが、C には例外がない）
- 案 b：glibc と同じ番号を返して続ける（未定義動作を黙って通すことになる）

### 案のまま進める所

- **扱う書き方**：`pthread_t`・`pthread_create`（属性は `NULL` だけ）・`pthread_join`（戻り値を受け取る形と `NULL`）・`pthread_detach`・`pthread_exit`（`main` 以外のスレッドの中だけ）。`pthread_mutex_t`（`PTHREAD_MUTEX_INITIALIZER`・`pthread_mutex_init(&m, NULL)`・`pthread_mutex_destroy`）の `lock`・`unlock`・`trylock`。`pthread_cond_t`（`PTHREAD_COND_INITIALIZER`・`pthread_cond_init`・`pthread_cond_destroy`）の `wait`・`signal`・`broadcast`。関数はどれも、うまくいけば 0 を返す（`if (pthread_create(…) != 0)` の書き方がそのまま動く）。構造体のフィールドの mutex（`pthread_mutex_lock(&q->lock)`）も使える
- **まだ扱わないもの**：属性（`pthread_attr_t`・`pthread_mutexattr_t`）、`pthread_self`・`pthread_equal`、`pthread_cancel`、`pthread_once`、`pthread_rwlock_*`・`pthread_barrier_*`・`pthread_spin_*`、`<semaphore.h>`、`pthread_cond_timedwait`、スレッドごとの変数（`pthread_key_*`・`_Thread_local`）、C11 の `<threads.h>`（★1 のとおり）
- **★7・★8 は C でも同じ**：`pthread_cond_signal` は待ち始めた順に起こし、偽りの目覚めは起こさない
- **見出し**：`pthread_create` の最初の引数の名前を添える（`thread 1 (a)`・`thread 2 (ts[0])`）
- **デッドロック**：誰も起こさない `pthread_cond_wait` は、段階 1・2 と同じく、誰が何を待っているかの説明で止める（持っている mutex をもう一度 `lock` したとき（glibc の既定の mutex は止まったまま返らない）は、作るときに C++ と同じ未定義動作の説明にした。「段階 3 で決めたこと」）
- **本物との比べ方**：段階 1・2 と同じ（出力・gdb のスレッドごとの変数の状態・TSan）。C の題材は `tests/cases/` に置く（C の題材の場所）
- **サンプル**：C 版に、mutex で数える題材と、条件変数の生産者と消費者を 1 本ずつ足す

## 段階 3 で決めたこと・分かったこと（2026-12-14、作りながら）

- **使える形**：`pthread_create`（属性は `NULL`）・`pthread_join`（戻り値を受け取る形と `NULL`）・`pthread_detach`・`pthread_exit`（`main` 以外）、`pthread_mutex_t`（`PTHREAD_MUTEX_INITIALIZER`・`pthread_mutex_init`・`pthread_mutex_destroy`・`lock`・`unlock`・`trylock`）、`pthread_cond_t`（`PTHREAD_COND_INITIALIZER`・`pthread_cond_init`・`pthread_cond_destroy`・`wait`・`signal`・`broadcast`）、`pthread_t ts[3]` などの配列、構造体のフィールドの mutex（`&q->lock`）、`<unistd.h>` の `sleep`・`usleep`（★12）、`<stdatomic.h>` の `atomic_int` などの型・`_Atomic int`・`atomic_load`・`atomic_store`・`atomic_init`・`atomic_exchange`・`atomic_fetch_add`・`sub`・`and`・`or`・`xor`（★13。gcc の総称の関数と同じく、ふつうの `int` を指すポインタにも使える）
- **数をポインタに入れる書き方**：pthread の引数と戻り値に使う `(void *)(intptr_t)1`・`(int)(intptr_t)ret` を扱うようにした（今までは「整数をポインタに変換することは、まだ対応していません」）。数から作ったポインタは、アドレス 0 の見せかけの箱を指し、位置（offset）に数を持つ。`%p`・比べる演算・数に戻すことはでき、画面では `0x2a` と見せ、矢印は描かない。指す先を使うと未定義動作として止める（「数から作ったアドレスの先を読もうとしました」）。入れられるのは 8 バイトの整数（`intptr_t`・`long`）からだけ（`(void *)n` の `int` は、今までどおり「まだ対応していません」に、`intptr_t` を通す書き方を添えた）
- **pthread_t に書く順**：glibc と同じく、スレッドを動かす前に `pthread_t` へ書く。後で書くと、作ったスレッドが同じ変数を読んだとき（`pthread_join(self, NULL)` など）、データ競合と言ってしまった
- **★11 の形**：途中で打ち切ったスレッドは「⚠ スレッド thread 1 (a) は、pthread_join で待たないまま main が終わったので、途中で止まりました」、終わったが片付けていないスレッドは「⚠ スレッド thread 2 (b) は終わりましたが、pthread_join も pthread_detach もしていません」。`detach` したスレッドは段階 1 と同じ注意
- **★14 の形**：止める説明に「POSIX では未定義動作です。本物はエラーの番号を返して、そのまま続くことがあります」を添える。作っていない `pthread_t`（大域の 0）・自分自身の `join` も同じ。持っている mutex をもう一度 `lock` するのは、C++ と同じく未定義動作として止める（設計の「デッドロックとして説明する」から変えた。止まる所と説明が C++ とそろう）。一方、自分で持っている mutex の `pthread_mutex_trylock` は、POSIX が `EBUSY`（16）を返すと決めているので、止めずに 16 を返す（C++ の `try_lock` と違う）
- **初期化していない mutex**：関数の中で初期化子のない `pthread_mutex_t`・`pthread_cond_t` は、`pthread_mutex_init`・`pthread_cond_init` の前に使うと未定義動作として止める（大域の変数は 0 で始まり、glibc ではそのまま使えるので止めない）
- **例 3（ループの変数のアドレス `&i`）**：エンジンは「なくなった変数 `i` を、ポインタを通して読もうとしました」で止まる（スレッドは `main` が `join` で止まってから動くので、そのときには最初の `for` の `i` の寿命が終わっている）。本物の TSan はデータ競合と言うが、どちらも未定義動作で、直し方（値を配列に入れて、その要素のアドレスを渡す）は同じ
- **待ちの説明**：`pthread_cond_wait` は「`cv` の pthread_cond_signal を待っています」（英語は `waiting for signal cv`）、`sleep(1)` は「sleep(1) で 1 秒待っています」、`usleep(500)` は「usleep(500) で 500 マイクロ秒待っています」。画面の「まだ動いていない」の文言は、C 版を「{line} 行目で pthread_create で作り」にした（C++ 版は今までどおり std::thread）
- **ヘッダーと文面**（gcc 13 で確かめた）：`<pthread.h>`・`<unistd.h>` は `size_t` と `NULL` も定める。`usleep` は、最初の `#include` より前に `#define _DEFAULT_SOURCE`（か `_GNU_SOURCE` など）を書いたときだけ使え、書かなければ gcc と同じ `implicit declaration of function 'usleep'; did you mean 'sleep'?` で止める（gcc 13 は警告、14 はエラー。`tests/stricter/`）。`pthread_create` に形の違う関数を渡したときの説明には、`void *名前(void *arg)` の書き方を添えた
- **まだのもの（「まだ対応していません」）**：属性（`pthread_attr_t` などの型と、`NULL` でない 2 つ目の引数）、`pthread_self`・`pthread_equal`・`pthread_cancel`・`pthread_once`・`pthread_cond_timedwait`・`pthread_rwlock_*`・`pthread_barrier_*`・`pthread_spin_*`・`pthread_key_*`・`nanosleep`、`main` の中の `pthread_exit`、`pthread_t` と数の受け渡し（`pthread_t t = 0;`）、`pthread_mutex_t` を写すこと、`memory_order` を指定する `_explicit` の関数と `atomic_compare_exchange_*`、整数でない値（`double`・構造体・ポインタ）の `atomic_load`・`atomic_store`・`atomic_exchange` と、ポインタの `atomic_fetch_add`（gcc の総称の関数は通す。`double`・`bool` の足し引きは gcc もエラーにするので、gcc と同じ文面で止める）、`<stdatomic.h>` の `atomic_flag_*`・`atomic_thread_fence`・`atomic_signal_fence`
- **本物との比べ方**：C の題材 28〜32（`tests/cases/`）とサンプル 36・37 を、gcc の出力（`_anyorder` は行を並べ替えて）・gdb のスレッドごとの変数の状態（`pthread_t`・`pthread_mutex_t`・`pthread_cond_t` は両方とも比べない。値を入れる前の `pthread_t` も型で見分けて外す）・TSan（`tests/race.test.js` に C の 3 件と、競合のない 5 本）と比べる。gdb の道具は、C には例外がないので `catch catch` を C++ のときだけにした
- **標準ライブラリの数え上げ**（ADR-028 決定 10）：`stdatomic.h` を使えるヘッダーに数え（12 個）、その中の `atomic_flag_*` など 6 つは「まだ対応していません」と言う

## 利用者に見える例（段階 3。tests/adr-examples.test.js の ADR-048 段階 3 例 1〜4）

1. **作って待つ**：`pthread_create(&a, NULL, square, (void *)(intptr_t)7);` で流れに `thread 1 (a)` が足され、`pthread_join(a, &ret);` の間 `main` は「`thread 1 (a)` の終わりを待っている」。`ret` には `49` が入る
2. **mutex**：`pthread_mutex_lock(&m); count++; pthread_mutex_unlock(&m);` を 2 つのスレッドで 100 回ずつ行うと `200`。`count++;` だけにすると、データ競合（`count` を同期なしで使いました）で止まる
3. **ループの変数のアドレスを渡す誤り**：`for (int i = 0; i < 3; i++) pthread_create(&ts[i], NULL, show, &i);` は、スレッドの `*(int *)arg` の行で「なくなった変数 `i` を、ポインタを通して読もうとしました」で止まる
4. **条件変数**：`while (!ready) pthread_cond_wait(&cv, &m);` で止まったスレッドは「`cv` の pthread_cond_signal を待っている」と見え、`main` の `pthread_cond_signal(&cv);` で起きて `go` を出す

## 影響（段階 3）

- `src/engine/types.js`・`parse.js`・`builtins.js`・`std-typedefs.js`・`std-names.js`：`pthread_t`・`pthread_mutex_t`・`pthread_cond_t`、`<pthread.h>`・`<unistd.h>`・`<stdatomic.h>`、`_Atomic`、`_DEFAULT_SOURCE` の印、関数の型
- `src/engine/check.js`：`PTHREAD_*_INITIALIZER` の宣言、`usleep` の検査、`<stdatomic.h>` の関数、`pthread_t` と C の mutex の受け渡しの誤り（gcc と同じ文面）、まだ扱わない関数の一覧
- `src/engine/interpreter.js`：`pthreadCall`・`cAtomicCall`、数とポインタの変換。`threads.js`：文面の C と C++ の違い、`sleep` の待ちの説明。`memory.js`・`show.js`・`src/lib/to-json.js`：数から作ったポインタ、大域の `pthread_t`。`c-debugger.js`：★11 の注意・待ちの説明。`src/lang/c.js`・`cpp.js`：作る所の文言
- テスト：題材 `tests/cases/28〜32`（gcc・gdb はスレッドごと・TSan）、`tests/race.test.js` に C の 3 件と競合のない 5 本、`tests/threads.test.js` に 11 件、compile-errors 4 本・stricter 3 本・unsupported 6 本、ADR-048 段階 3 例 1〜4（直す前で落ちることを確かめた）、わざと壊す確認（mutation）に 10 通り
- サンプル（C 版）：mutex で和を足す（`36_pthread_mutex`）・条件変数の生産者と消費者（`37_pthread_cond`）
- 文書：library.md 日英（数え上げ・Known Limitations）・README 日英・C のマニュアル日英・開発計画・台帳 XR-053
