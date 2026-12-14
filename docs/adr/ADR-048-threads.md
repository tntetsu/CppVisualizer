# ADR-048: スレッド（扱う範囲と見せ方）

- ステータス: 採用（2026-12-14。田中さんが ★1〜★6 を勧める案（案 a）のとおりに決めた。同じ日に段階 1 を作り始めた）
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
