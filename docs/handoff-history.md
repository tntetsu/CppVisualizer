# 引継ぎの履歴

[handoff.md](handoff.md)（今の状態だけ）から移した、過去のセッションの引継ぎ。新しいものが上。**ここに書いた「次にやること」は、その時点のもので、今の手順ではない**（今の手順は handoff.md）。経緯を調べるとき・JavaVisualizer の対応表（下の 3 節）を見るときに読む。

## 0'. 2026-12-30 の初めまでの引継ぎ（台帳 XR-070・XR-075、単体 0.1.21・0.1.22、HAR-044。どれも push・公開まで済み。見出しは移す前のもの：2026-12-29。台帳 XR-070（本物では動くのに止めていた 8 種類）と XR-075 の C・C++ の分（assert・iomanip・sstream）を作ってコミットした（add9b6f）。push 済み・公開の実行中。その前（2026-12-27 まで。ADR-050・0.1.20・HAR-043）は handoff-history.md の先頭）

### 今の状態

- **依頼**（田中さん、2026-12-29）：台帳 XR-070 と、XR-075 の CppVisualizer の分。順番は ①`vector<int> v{1, 2, 3};`・`typedef int bool;` ②XR-070 の残り 6 つ ③assert ④`<iomanip>`・`<sstream>`（先に ADR）。XR-074 の C・C++ の分は今回は扱わない。評価の題材（Rosetta Code）は写さない・`../Visualizers-papers/evaluation/unseen` は見ない
- **XR-070（8 つとも直した）**：C は `typedef int bool;`（`<stdbool.h>` なしの bool・true・false はふつうの名前。なしで `bool b;` は gcc と同じ `unknown type name 'bool'`）、`printf("%.*s", 2, p)`（精度までしか読まない。strncpy・strncmp も）、型と同じ名前の変数 `node node = &s;`、添字の引数 18 個以上の printf。C++ は `vector<int> v{1, 2, 3};`、`unsigned(3)`・`long(x)`、まだ値のない配列への `for (auto &c : a) c = 1;`、自分で書いた `operator<<(ostream &, const vector<int> &)`。ついでに `i < int(v.size())` も直した。止め続けること（精度が配列より長い `%.*s`・範囲 for の参照の読み）は tests/ub.test.js に 8 件
- **assert（ADR-051）**：`<assert.h>`・`<cassert>`。成り立たないとその行で止まり、条件を見せる（単体の error.type は `AssertionFailed`）。`#define NDEBUG` が前にあれば条件を評価しない。tests/assert.test.js（本物の stderr・SIGABRT と比べる 13 件）
- **`<iomanip>`・`<sstream>`（ADR-052。★1〜★4 は勧める案 a で作った。田中さんの確認はまだ）**：操作子（setw は 1 回、ほかは続く）、stringstream・ostringstream・istringstream（局所・大域の変数と参照の引数）、区切りの文字の getline、eof・fail・good・clear、`cin >> bool`、`!cin`。ビューは画面を変えず `"12▸ 34 56"`・`(eof, fail)`。値で返す関数・フィールド・vector の要素・`ios::` の印・`ws`・`quoted`・`ignore` などは「まだ対応していません」
- **テスト**：題材 C 35〜38・C++ 68〜72（gcc・g++ と出力、gdb と変数の変化）、tests/iomanip.test.js（乱数 750 行を g++ と行ごとに）、compile-errors（C 7 本・C++ 25 本）、unsupported 10 本、ADR-051 例 1〜3・ADR-052 例 1〜5（直す前は落ちることを確かめた）、わざと壊す確認（mutation）に 28 通り。既存の 168 本のトレースは前と同じ（compare-traces）
- **文書**：ADR-051・052、library.md 日英（error.type・値の JSON・Known Limitations・数え上げ 13/16・「次の版」の行）、README 日英、C・C++ のマニュアル日英、開発計画、反映済みの印 ADR-052。古い「0. 最新」は handoff-history.md の先頭へ移した
- **コミットした（`add9b6f`）。push した**（2026-12-29、田中さん「コミット・プッシュ・公開をお願いします」）。CI（run 52538276047）と公開の実行（run 52538287527）は成功。C 版・C++ 版の公開ページの app.bundle.js に新しいエンジン（ostringstream・assertOff）が入っていることを確かめた。確認は 3 回目ですべて通った：coverage:check（行 99.7%。理由のない行なし）、test:dom（67 本・4757 件の表示がすべて前と同じ）、わざと壊す確認（mutation。変わった通りをすべて見つけた）、test:alone。途中で直したもの：std-typedefs の表（iomanip・sstream で使える size_t など）、getline の先が const の文字列のときの文面（g++ と同じ `std::istringstream&`）
- **台帳**：XR-070 を done、XR-075 は CppVisualizer にチェック（4 つとも付いたので done）。`../agentic-coding-notes` の `31c1829`（push していない）
- **単体 0.1.21**（田中さん「単体 0.1.21 も出してください」）：版の文字を 0.1.21 に書き換えてコミットした。compare-lib-release は 354 件のうち 18 件だけが違う（新しい題材 9 本の日英）。確認は通った（coverage:check は同時に流した回に interpreter.js:575 の 1 行が「通っていない」と出たが、単独で流すと出ない。原因は確かめていない。test:dom は 67 本・4757 件すべて同じ）。コミット `6f1d45f` を push し、Release `cpp-interpreter-v0.1.21`（4 つのファイル）を作った。公開の実行をもう 1 回流している（run 52541102825。成功。https://tntetsu.github.io/CppVisualizer/lib/cpp-interpreter-0.1.21.js が取れる）。**push の CI（run 52540954517）は落ちた**：coverage:check で interpreter.js:575（thread・async に関数へのポインタを渡す行。今回の変更の行ではない）が「通っていない」と出た。同じコミットの公開の実行では通り、手元でも同時に流した 1 回だけ出た。届くテストが実行によって通ったり通らなかったりする。**原因が分かって直した（コミット前。HAR-044）**：印を入れて全テストを流すと、どのテストもその行に届いていなかった（ふだんの「通っている」のほうがぶれ。印は元に戻した）。届く例 `void (*fp)(int) = addTo; thread t(fp, 5);`・`thread u(&addTo, 7);`・`async(gp, 21)` はエンジンの誤りで落ちていた（ADR-048 の段階 1 から）。interpreter.js の prepareTask を直し（関数へのポインタから定義を引く）、題材 tests/cpp-cases/73_thread_function_pointer.cpp（g++・gdb と同じ）、わざと壊す確認（mutation）1 通り、docs/harness/HAR-044・README の表、library.md 日英の「次の版」の行を足した。3 つの確認と test:alone は通った（test:dom は 67 本・4757 件同じ）。コミットした（下の「次にやること」の番号）。push は田中さんに確かめてから（0.1.21 にはこの誤りが残っている。次の版で直る）
- **JS のエンジンのタグ上げ（jsinterpreter-lezer のセッションの依頼。台帳 XR-073・XR-037）＝ コミット済み（`a6074c1`）・push していない**：ci.yml の INTERP_LEZER_REF と CLAUDE.md を multilang-lezer-2026.12.29 に。新旧のタグのエンジンを取り出して、依頼に書かれた振る舞いの変化（`{ }` のアロー関数の次の行の `[`、同じ行の `(`・`[` の構文エラー、`&&` の文面、続けて読む形は前と同じ）を確かめた。画面の bundle（../JSVisualizer-multilang/web/interpreter.bundle.js。git に入っていない）を新しいタグで作り直した。台帳 XR-037 に 1 行（agentic-coding-notes の `baf2bb5`。push していない）。依頼元に SendMessage で返事をした（コミットの番号・確かめたこと・上に 172cd30 が乗っていること）。push は依頼元が田中さんの許可を取って行う
- この引継ぎの書き直しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）

### 次のセッションの最初にやること

1. `git status -sb`。**`172cd30` を push した**（2026-12-30、田中さん「172cd30 を push して、単体 0.1.22 も出してください」。タグ上げの `a6074c1` も一緒に出た。依頼元への知らせはまだ）。push の CI（run 52547697808）は成功
2. **単体 0.1.22 を出す途中**：版の文字を 0.1.22 に書き換えた（version.js・c/cpp-interpreter.js・lib/example.html・README 日英・library.md 日英。コミット前）。compare-lib-release と 3 つの確認・test:alone を流している。残り：コミット → push → `node scripts/build-lib.mjs --release` → Release `cpp-interpreter-v0.1.22`（題は「c-interpreter / cpp-interpreter 0.1.22」。4 つのファイル）→ `gh workflow run ci.yml --ref main`（Pages の lib/ に置く。走っている間は push しない）→ lib/cpp-interpreter-0.1.22.js が取れることを確かめる
3. 依頼元（jsinterpreter-lezer のセッション）に、a6074c1 が 172cd30 と一緒に push されたことと CI の結果を知らせる
4. **台帳 XR-074 の C・C++ の分（0.1.22 のあとで始める）**：Visualizers-papers のセッションから、田中さんに頼まれたとして依頼が来た（2026-12-30。前の依頼の「今回は扱いません」は XR-070 の回の話）。内容は、未対応を書き間違いのように知らせない。手本は PyVisualizer ADR-051・JavaVisualizer ADR-034（`src/engine/known-names.js` の名前の表、文面「… は C++ にはありますが、…」、英語 `… exists in C++, but it is not supported yet`）。約束：Rosetta Code は写さない、`evaluation/unseen` は見ない、push・公開は田中さんに確認、ADR-004 の文面は変えない。終わったら台帳 XR-074 を済み・done に（自分のファイルだけ add）。今の版で確かめた例（scratchpad の k/）：まだ書き間違いのように言うもの＝文・宣言・型のマクロ、`time_t`・`clock_t`、`_Generic`、`using I = int;`、`constexpr`、`enum class`、`string_view`、`if (auto n = …; …)`、`0b101`。逆に `vectr<int>`（つづりの誤り）を「まだ対応していません」と言う
5. 田中さんに確かめること（残り）：台帳（`31c1829`・`baf2bb5`）の push、ADR-052 の ★1〜★4（案 a）でよいか、サンプルに iomanip・sstream の例を足すか

## 0'. 2026-12-27 までのセッションの引継ぎ（台帳 XR-070・XR-075 の作業を始める前の「今の状態」。どれも済み（push・公開まで）。見出しは移す前のもの：（2026-12-27。台帳 XR-062（ADR-050）は公開まで済み。単体 0.1.20 も公開まで済み。JS のエンジンのタグ上げも push 済み。その前は 2026-12-14。スレッド（ADR-048）の段階 1 と gdb の比べ方は push 済み。段階 2 を作った（コミット前）。その前のセッション（ADR-045〜047・0.1.17 の公開・ずれ 2 つ）は handoff-history.md の先頭））

### 今の状態

- **依頼**：agentic-coding-notes のセッション（田中さんの指示）から「ADR-048 の段階 1 を作り始める」。C++ を先に、Python は C++ のあとで Java と C++ を手本に作る。台帳 XR-053 に C++ の段落を書く。コミット・push・Release はそのたびに田中さんに確かめる
- **段階 1 を作った**：`<thread>`（thread・join・joinable・detach・vector<thread>・`t = thread(f)`）、`this_thread::sleep_for`（chrono の時間・`100ms`、仮の時計）、`<mutex>`（lock・unlock・try_lock・lock_guard・unique_lock。クラスのフィールドの mutex も）、`<atomic>`（整数と bool）。データ競合は TSan と同じ所で止める、terminate・デッドロック・二重 lock・持っていない unlock・detach の注意。記録は FlowRecorder（145 本のトレースは前と同じ）。インタープリター単体の値の JSON（thread・mutex・lock）と `flows` の欄
- **テスト**：題材 58〜60（g++）、サンプル 45_threads_mutex・46_atomic_count（g++）、race.test.js（TSan 5 件＋競合なし 3 件）、threads.test.js（17）、compile-errors 17 本、unsupported 9 本、ADR-048 例 1〜5（直す前は 5 つとも落ちることを確かめた）、わざと壊す確認（mutation）に 8 通り
- **文書**：ADR-048 に「段階 1 で決めたこと」と例、README 日英・C++ マニュアル日英（サンプル 37）・library.md 日英（値・欄・種類・Known Limitations・次の版）・開発計画、反映済みの印 ADR-048。台帳 XR-053 に C++ の段落
- **gdb とスレッドごとに比べるようにした（109c829。push した。CI は run 49256983070 で成功）**：trace_states.py の main_threads（scheduler-locking step・step-mode on・戻り先にスレッドだけの一時的なブレークポイント）と state-changes.js の threadStateChanges。line-state.test.js は 149 本すべて通る（スレッドの 5 本も）。ADR-048 の「gdb との比べ方」を書き直した。わざと壊す確認に 1 通り足した。coverage:check は通った。わざと壊す確認（mutation）は、変わった 24 通りをすべて見つけた（足した 1 通りも line-state.test.js が見つけた）。src を変えていないので test:dom は流していない
- **段階 2 の設計の案**（田中さん「段階２を進めてください」）：ADR-048 の追記「段階 2 の設計」に、本物で確かめたことと ★7〜★10（notify の順・偽りの目覚め・async の起動の仕方・future_error を捕まえるか）を書いた。田中さんが ★7〜★10 をすべて案 a で決めた
- **段階 2 を作った（コミットしていない）**：condition_variable（wait・述語つき wait・notify_one・notify_all。待ち始めた順）・std::async（launch::async・deferred）・future・promise・scoped_lock・std::lock・defer_lock・thread と future の std::move・vector<future<int>>・受け取らない async の注意（-Wunused-result）。段階 1 の join・unique_lock の誤りは std::system_error に（catch で捕まえられる。捕まえなければ説明を添えた terminate）。ヘッダーは g++ 13 で確かめた（<future> は thread・mutex なども含む）。scoped_lock・std::lock は、libstdc++ の手順を写すと 3 つのスレッドで終わらなくなったので「全部空いていれば一度に取り、空いていなければ何も持たずに待つ」にした（ADR-048「段階 2 で決めたこと」）。gdb の道具は、スレッドごとの進め方にも catch catch を足し、future_error・system_error を例外の型に足した
- **段階 2 のテスト**：題材 61〜65（g++・gdb スレッドごと・TSan、ここまでは個別に流して通った）、サンプル 47_producer_consumer・48_async_future（g++ と出力が同じ。テストは裏で流している途中）、race.test.js に 1 件、threads.test.js に 16 件、compile-errors 12 本、unsupported（動くようになった 3 本を外し、まだの 7 本を足した）、ADR-048 段階 2 例 1〜4（直す前は 4 つとも落ちることを確かめた）、わざと壊す確認（mutation）に 9 通り。ADR-041 の typedef の表に condition_variable・future・system_error
- **段階 2 の文書**：ADR-048 に「段階 2 で決めたこと」・例・影響、README 日英、C++ マニュアル日英（サンプル 39）、library.md 日英（値の JSON・待ちの文字列・種類・Known Limitations の例を `#include <shared_mutex>` に・次の版）、開発計画。台帳 XR-053 に「C++ の段階 2」の段落（agentic-coding-notes。コミットしていない。同じファイルにほかのセッションのコミットしていない変更があるので、コミットするときは自分の段落だけを入れる）
- **段階 2 の 3 つの確認（1 回目）**：test:dom は通った（63 本・4473 件すべて同じ。新しいサンプル 2 本は比べる相手なし）。coverage:check は、C++ マニュアルの日英で段階 2 の文のコードの並びが違って落ちた → 日英の `<code>` の並びを揃えた（`wait(lk, [] { return ready; })` など）。わざと壊す確認（mutation）は 263 通りのうち「scoped_lock が 2 つ目からの mutex の空きを確かめない」を見逃した → threads.test.js に「2 つ目の mutex がほかのスレッドに取られていても空くまで待つ」を足し（g++ と同じ出力。壊すと落ちることを確かめた）、その通りのテストを threads.test.js にした。流し直しで、わざと壊す確認（mutation）は変わった 16 通りすべて見つけた。coverage:check は、マニュアルの「まだ」の行の英語の語順（promise の set_exception）でも落ちたので揃えた。次は全テストが通り、理由のない行が 2 行（parse.js の scoped_lock<…> の型を書いた形）出たので、threads.test.js に `scoped_lock<mutex, mutex> lk(a, b);` を、unsupported に scoped_lock_empty.cpp（`scoped_lock<>`）を足した。**3 つの確認はすべて通った**：coverage:check（全テストが通り、理由のない行 0。行 99.7%）・test:dom（表示は変わらない）・わざと壊す確認（mutation）（最後の流し直しで変わった 10 通りすべてを見つけた）
- **段階 2 をコミットした**（田中さん「コミットしてください」）：このリポジトリ `e294c30`（push していない）と、台帳 XR-053 の「C++ の段階 2」の段落だけ agentic-coding-notes `89315f2`（台帳は push しない。同じファイルの Python の段落と docs/feature-parity.md はほかのセッションの変更なので入れていない）。依頼元（台帳のXR-029・037の完了状況）に SendMessage で報告した
- **段階 3（C の pthread）の設計の案**（田中さん「第3段階」）：ADR-048 の追記「段階 3 の設計」に、本物（gcc 13.3・glibc 2.39）で確かめたことと ★11〜★14（join しないまま main が終わるスレッド・sleep と usleep・stdatomic.h・本物がエラーの番号を返す誤り）を書いた。田中さんが ★11〜★14 をすべて案 a で決めた（ADR に書いた。コミットしていない）
- **段階 3 を作っている途中（コミットしていない）**：型（pthread_t・pthread_mutex_t・pthread_cond_t）、ヘッダー（pthread.h・unistd.h・stdatomic.h）、`_Atomic int`、`PTHREAD_*_INITIALIZER`、評価器の pthreadCall（create・join・detach・exit・mutex・cond・sleep・usleep）、stdatomic の関数、数から作ったポインタ（`(void *)(intptr_t)1`。INT_BLOCK）、★11 の注意、★14 の未定義動作、C 版の文言。題材 tests/cases/28〜32（gcc と出力が同じ・gdb とスレッドごとに同じ・TSan も同じ）、race.test.js に C の 3 件＋競合なし 5 件、library-limits の振り分け（stdatomic.h が使えるヘッダーに）、std-typedefs の表
- **段階 3 のテストと文書もそろえた（コミットしていない）**：threads.test.js に C の 11 件、ADR-048 段階 3 例 1〜4（直す前は 4 つとも落ちることを確かめた）、compile-errors 4 本・stricter 3 本・unsupported 6 本、C のサンプル 36_pthread_mutex・37_pthread_cond（gcc・gdb と同じ）、わざと壊す確認（mutation）に 10 通り。ADR-048 に「段階 3 で決めたこと」・例・影響（持っている mutex の 2 度目の lock は、設計の「デッドロック」から C++ と同じ未定義動作に変えた）、README 日英・C のマニュアル日英（サンプル 28）・library.md 日英（値の JSON・未定義動作・次の版）・開発計画・race.test.js の説明。台帳 XR-053 に「C の段階 3」の段落（agentic-coding-notes。コミットしていない。同じファイルのほかのセッションの変更は入れない）
- **段階 3 の 3 つの確認（1 回目）**：test:dom は通った（65 本・4615 件すべて同じ）、わざと壊す確認（mutation）は 271 通りすべて見つけた。coverage:check は、structure.js（gcc と同じ順に文の形を読む所）が `pthread_mutex_t` などを型と知らず、C のサンプル・題材を構文の誤りとした → 型の登録を `includeTypedefs` に移し、まだ扱わない `pthread_attr_t` なども structure.js では型として読むようにした。30_stdatomic.c の printf の引数の中の 2 つの関数の呼び出し（HAR-018）も変数に移した
- **2 回目**：test:dom・わざと壊す確認（mutation）は通った。coverage:check は全テストが通り、理由のない行が 4 行 → 使っていない syncArgLabel を消し、pthreadCall の守りの行を登録。atomic の 1 つ目の引数の検査は、gcc と比べると誤っていた（gcc は double・構造体の atomic_load などを通す）ので、足し引きの double・bool とポインタでない引数は gcc と同じ文面、ほかは「まだ」にし、compile-errors 2 本・unsupported 1 本を足した
- **3 回目：3 つの確認はすべて通った**：coverage:check（全テストが通り、理由のない行 0。行 99.7%）・test:dom（65 本・4615 件すべて同じ。新しいサンプル 2 本は比べる相手なし）・わざと壊す確認（mutation）（変わった 186 通りすべて見つけた）
- **段階 3 をコミットした**（田中さん「一つ目とふたつつめ」）：このリポジトリ `76449f4`（push していない）と、台帳 XR-053 の「C の段階 3」の段落だけ agentic-coding-notes `c6bfa74`（台帳は push しない。同じファイルの Python の段落と docs/feature-parity.md はほかのセッションの変更なので入れていない）。依頼元に SendMessage で報告した
- **push した**（田中さん「プッシュしてください」）：e294c30（段階 2）・76449f4（段階 3）。CI は run 49296521949 で落ちた：line-state.test.js の題材 29_pthread_cond.c で、gdb の main の `sum` に途中の値 30 が見えた（消費者が main の変数をポインタで書いていたので、`pthread_join(p)` の所で main が見る値が本物の動く順で変わる。手元ではたまたま揃っていた）。公開（Pages）はしていない
- **題材 29 を直した（コミットしていない）**：和は消費者の変数で足し、`pthread_join` の戻り値で返す形に。gcc と出力が同じ、line-state・oracle・race などは通る。ほかの題材（28・30〜32・サンプル 36・37）は main のローカル変数をほかのスレッドが書かないので同じことは起きない
- **題材 29 の直しをコミットして push した**（田中さん「お願いします」。5fae28c）。CI は run 49299055304 で成功。公開（Pages）はしていない。この書き込みはコミットしていない（HAR-028。次の作業のコミットと一緒に出す）
- **インタープリター単体 0.1.18 の準備**（田中さん「たんたいばんを進めてください」）：version.js・README 日英・library.md 日英・example.html・c-interpreter.js・cpp-interpreter.js の版を 0.1.18 に、変更の記録の「次の版」を 0.1.18（2026-12-14）に、「次の版から」を「0.1.18 から」に。compare-lib-release は 328 件のうち 38 件（スレッドの題材とサンプル 19 本 × 日英。0.1.17 では「まだ」で止まっていたもの）だけが違う。coverage:check は通った（理由のない行 0）。版上げをコミットした（c589769）
- **0.1.18 の push・Release・公開**（田中さん「お願いします」）：c589769 を push した。CI run 49300957030 が落ちた：race.test.js の段階 1 の「参照でキャプチャしたローカル変数」で、本物の TSan の今と先の読み書きが入れ替わった（本物ではどちらのスレッドが先に動くかが実行ごとに変わる）。比べ方を「同じ組なら入れ替わっていてもよい」に直した（assertSameRace。C の比較も）。coverage:check とわざと壊す確認（mutation）（変わった 2 通りすべて見つけた）は通った。直しをコミットして push した（fd14baf）。CI run 49302285551 は成功。`--release` で 4 つを作り（BUILD の commit は fd14baf）、Release cpp-interpreter-v0.1.18（対象 fd14baf）を作った。公開のワークフロー run 49303398373 は、テストの race.test.js の C の「片方のスレッドだけが mutex で守る」が落ちて公開されなかった（サイトは前のまま。Pages の lib/ に 0.1.18 はまだない）。本物で b が先に動き、行は入れ替わったが読み書きの種類は入れ替わらなかった（読んで書く行では後から動いた側の読み出しが知らされる）→ 行が入れ替わったときは種類が入れ替わっても同じでもよいことにした。coverage:check とわざと壊す確認（mutation）は通った。直しをコミットして push した（02c5d97）。CI run 49305003372 は成功。公開のワークフロー run 49306263425 は成功（test・deploy）。Pages の lib/c-・cpp-interpreter-0.1.18.js は 200 で dist/ と同じバイト、0.1.17 も残る、C 版・C++ 版のサイトは 200。Pages のファイルで pthread の mutex のプログラムが 200 を出す（CLI は前の版と同じく Release だけ）。**0.1.18 は公開まで済んだ**。この結果の書き込みはコミットしていない（HAR-028。次の作業のコミットと一緒に出す）
- **次（田中さん「続けてください」）**：開発計画の順の最後「ラベル・goto」。本物（gcc・g++ 13.3）で確かめたことと ★1〜★4（飛べる先の範囲・宣言の飛び越え・画面の見せ方・使わないラベルと GNU の拡張）を下書き docs/drafts/ADR-049-goto.md に書いた（コミットしていない）。田中さんが ★1〜★4 をすべて案 a で決めた。**作った（コミットしていない）**：ADR を docs/adr/ADR-049-goto.md へ移し「作って決めたこと」「影響」を書いた。parse・structure・check・interpreter（GotoSignal・gotoWithin）・notices（-Wunused-label・関数の終わりの判定）・lang/c.js。題材 tests/cases/33・34・tests/cpp-cases/66（gcc・g++・gdb と同じ）、tests/goto.test.js（10）、compile-errors 2・cpp-compile-errors 1・unsupported 3・notices 1、ADR-049 例 1〜4（直す前は 4 つとも落ちる）、わざと壊す確認（mutation）に 10 通り（古くなった 2 通りも直した）。README 日英・C と C++ のマニュアル日英・library.md 日英（次の版）・開発計画・反映済みの印 ADR-049。★3 の「goto の行で止まる」は、break の本当の止まり方（その行では止まらない）に合わせて直した（ADR に書いた。田中さんに伝える）。3 つの確認の 1 回目：test:dom は通った（67 本・4757 件すべて同じ）、わざと壊す確認（mutation）は 261 通りすべて見つけた、coverage:check は全テストが通ったが、switch の中の登録済みの守りの行を書き換えたので登録と合わない行が 3 行 → coverage-allowlist.json の登録を新しい行に合わせ、流し直した coverage:check は通った（理由のない行 0。行 99.7%）。**3 つの確認はすべて通った**。コミットした（a7a4143。田中さん「コミットしてください」）。**田中さん「プッシュして公開まで進めてください」**（2026-12-15）：compare-lib-release は 334 件のうち新しい題材 33・34・66 の 6 件だけが違う、coverage:check は通った（古い登録 2 件の知らせは測り方のぶれ。失敗ではない）。版のコミット f6ead60 と a7a4143 を push（`02c5d97..f6ead60`）、CI run 49320293579 success、Release cpp-interpreter-v0.1.19（4 つ、対象 f6ead60）を作った。公開の run 49391266399 は **test が落ち、deploy されなかった**（Pages の 0.1.19 は 404。サイトは前のまま。Pages の lib/ は Release のファイルを置くので、0.1.19 の Release はそのままでよい）。原因：coverage:check で check.js の algoFunc の 1 行（find・count・lower_bound・upper_bound・binary_search の値が要素と比べられない）を通すテストがなかった（手元では乱数のテストがたまに通していた。印を付けた全テストでは 0 回）。題材を足したら、英語の文面が g++ と違っていた（g++ はライブラリの中の型の書き方 `std::__cxx11::basic_string<char>`、値に const、upper_bound・binary_search は値が左）→ 直した（g++ と 8 通り同じを確かめた）。**作った（コミットしていない）**：check.js の文面、題材 tests/cpp-compile-errors/algo_count_elem_type.cpp・algo_upper_bound_elem_type.cpp、わざと壊す確認（mutation）に 1 通り、library.md 日英の「次の版」の行。**3 つの確認はすべて通った**（coverage は理由のない行 0、test:dom は 67 本・4757 件同じ、わざと壊す確認（mutation）は変わった 79 通りすべてを見つけた）。田中さん「お願いします」で直しをコミット（89abe67）・push（`f6ead60..89abe67`）した。**公開まで済んだ**：公開の run 49420743636 success（test・deploy とも。push の run 49420687673 も success）。Pages の lib/c-・cpp-interpreter-0.1.19.js は 200 で dist/ と同じバイト、0.1.18 も残る、C 版・C++ 版のサイトは 200。Pages のファイルで goto が動く（C は後ろへ飛ぶ繰り返しで 3、C++ は後ろへ飛ぶとき `drop 0`・`drop 1`）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）。次：開発計画で決めた順の作業はすべて済んだ。次にやることは田中さんに尋ねる。比較表 docs/feature-parity.md の「ラベル・goto」の欄はほかのセッションの変更があるので触っていない
- **スレッドの状態**：C++ の段階 1・2 と C の段階 3 は、サイトと単体 0.1.18 に公開まで済んだ。まだのもの（shared_mutex・recursive_mutex・wait_for・pthread_attr_t など）は ADR-048 と library.md の Known Limitations に書いてある。台帳 XR-053 の Python の分は PyVisualizer のセッションの作業 → Pages の lib/ の 0.1.18 を確かめる（Release は fd14baf のまま。作り直さない） → 田中さんにコミットを確かめる（このリポジトリの段階 3 と、台帳の自分の段落だけ）→ 依頼元に報告。段階 2（e294c30）と段階 3 の push は田中さんに確かめてから
- **まだ**：段階 3（C の pthread）。インタープリター単体の版（0.1.18）。依頼元への報告
- **3 つの確認は通った**（直したあとの流し直し）：coverage:check（全テストが通り、理由のない行 0。threads.js の `throw e;` の登録は今回は通ったので「古い登録」と出るが、失敗にはならない）・test:dom（61 本・4331 件すべて同じ。新しいサンプル 2 本は比べる相手なし）・わざと壊す確認（mutation）（変わった 68 通りすべて見つけた）。1 回目に見逃した 2 通り・理由のない行はテストと題材を足して直し、途中で `chrono::milliseconds d = 5;` を通していた抜けも直した
- **コミットした**（田中さん「コミットしてください」）：このリポジトリの段階 1 `e2ab6f0`（push していない）と、agentic-coding-notes の台帳 XR-053 の C++ の段落 `d4a69f3`（台帳は push しない。同じファイルの別のセッションの変更は含めていない）
- c897e39（ずれ 2 つ）・e2ab6f0（段階 1）・a371470（引継ぎ）を push した（田中さん「コミットしてプッシュしてください」）。CI は run 49252648521 で成功。公開（Pages）はしていない。前のセッションの公開の結果の書き込みもコミットしていない（HAR-028）
- **共通コアと JS のエンジンのタグ上げ（JSInterpreter の feature/js-lezer のセッションからの依頼、台帳 XR-060、2026-12-15）＝ 済み・push 済み（`8fb72ec`、CI は run 49484511266 で成功。公開はしていない）**：core 2026.12.15（81c7ef2）・lezer 2026.12.15（7621bec）。古い共通コア 12.08 との比較は 1,019 本 × 日英で違いなし。coverage:check・test:dom（67 本・4757 件同じ）・わざと壊す確認（mutation）（変わった 2 通り）・新しいタグだけの作業ツリーでの CI と同じ手順（テストは 4 ファイルだけ）が通った。台帳 XR-037 に 1 行足してコミットした（台帳は push しない）。push は依頼元のセッションが行った。画面の新しいタグ multilang-2026.12.15（JS の入力欄）は、依頼元の比べで C・C++ の表示に違いがなく、VISUALIZER_REF は急いで上げなくてよい（今は 12.12 のまま）。この引継ぎの変更はコミットしていない
- **台帳 XR-062（2026-12-27、田中さん「XRを読んで進めてください」）＝ コミット済み・push していない**：`vector` が領域を取り直したあとの古いイテレーター・ポインタ・参照（ADR-050）。(1) 矢印を消して `(invalid)` と書く（`map`・`set` の消した要素の `m.?` も `(invalid)` に）、(2) 要素への古いポインタ・参照を使うと `use-after-free` で止める。`memo[n] = f(n - 1)` のように代入の右辺で取り直すのは止めない。小さなプログラム 22 本を g++ の AddressSanitizer と比べて同じ（`swap` をまたぐ参照だけは「まだ対応していません」）。足した番号を除くとトレース 167 本は前と同じ。題材 67、ub 9 件、ADR-050 例 1〜4（例 1・2・4 は直す前に落ちる。例 3 は前から正しい動き）、library、わざと壊す確認（mutation）に 6 通り、文書（README・C++ マニュアル・library.md の日英・開発計画・印）。3 つの確認の結果は次の行。残した限界：範囲 for の本体でその `vector` に push_back すること。田中さんに確かめること：push・公開、台帳を done にすること
- **XR-062 の 3 つの確認はすべて通り、コミットした（田中さん「(invalid) のままで、確認が通ったらコミットしてください」。push・公開はしていない）**：coverage:check（理由のない行 0。行 99.7%）・test:dom（67 本・4757 件同じ）・わざと壊す確認（mutation）（変わった通りをすべて見つけた。印は 376 通り）。途中で直したもの：`v.back() = f()`（右辺で要素が増えると前の末尾に書いていた）、古くなった壊し方の登録 1 つ、見逃した 1 通りのテスト。同時に流すと深い再帰の画面テスト（tests/ui-deep-recursion.test.js）が 3 回のうち 2 回時間切れになり、単独では通った（この機械の空きメモリが少ないとき。CLAUDE.md の「同時に流す」を見直すかは田中さんに確かめる）。次：push・公開・台帳 XR-062 を done にすることを確かめる
- **XR-062 は公開まで済み・台帳も done**：bec32b7 を push（CI run 52117332432 成功）、公開の run 52119548176 成功。公開版で、記事の題材 2 本・参照・ポインタ・reserve の 5 本を日英で確かめた（`(invalid)`・矢印なし・止まる行が期待どおり）。台帳 XR-062 と一覧を済みにしてコミットした（agentic-coding-notes。push していない）
- **インタープリター単体 0.1.20**（田中さん「インタープリター単体 0.1.20 も出してください」）：版を上げた（version.js・README 日英・library.md 日英・example.html など）。compare-lib-release は 336 件のうち 12 件が違う：使えなくなったイテレーターの書き方（45・48・51・52・53 の日英）と、`back()` への代入の直し（67 の日英。g++ と同じ値）だけ。coverage:check・test:dom は通った（田中さん「0.1.20 のコミットから Release・公開まで進めてください」）。手順：コミット → push → CI → Release cpp-interpreter-v0.1.20（`node scripts/build-lib.mjs --release` の 4 つ）→ 公開のワークフロー → Pages の lib/ が dist/ と同じバイトかを確かめる。**途中でセッションが落ちたが、変更は失われていない。コミット（5281c22）・push は済み**。配布物 4 つは dist/ に作り、動くことを確かめた。push の CI run 52126201261 成功。Release cpp-interpreter-v0.1.20 を出した（4 つのハッシュは dist/ と同じ）。公開の run 52126889173 成功。Pages の lib/ の JS（版付きの 2 つと最新の 2 つ）は dist/ と同じバイト（CLI は前の版と同じく Pages には置かず、Release だけ）。**0.1.20 は済み**
- **JS のエンジンのタグ上げ（JSInterpreter-lezer のセッションの依頼、台帳 XR-063・XR-037）＝ コミット（1c5f353）・push 済み、台帳にも書いた（agentic-coding-notes の db087de。push 済み）、依頼元に返事をした**：ci.yml の INTERP_LEZER_REF と CLAUDE.md を `multilang-lezer-2026.12.27`（8e60ac0）に書き換えた。違いは JSInterpreter の非同期のエンジン（async.js）の 1 行だけで、共通コア・画面は変えない。確認：新旧のタグだけのきれいな写しで CI と同じ手順のビルドを比べる（公開物が同じはず）、続けて test:dom。通ったらコミット → 台帳 XR-037 の CppVisualizer の所に 1 行書いてコミット（push しない）→ 依頼元に番号と結果を SendMessage で返す。**push は田中さんがこのセッションで許可した（12-28「タグ上げのコミットも push してください」）**。ビルドの比較は通った（公開物 166 ファイルが同じ、テスト 4 ファイル 98 件で失敗 0）。test:dom は 67 本・4757 件同じ。わざと壊す確認（mutation）は変わった 2 通りを見つけた。push の CI は run 52129106098 で成功し、依頼元に知らせた。**済み**
- **深い再帰の画面のテストを単独で流す（HAR-043。田中さん「深い再帰の画面テストだけ単独で流す形にしてください」、2026-12-28）＝ 済み**：3 つの確認を同時に流すときは `coverage:check`・`mutation:check` に `-- --defer-alone` を付け、終わってから `npm run test:alone`（流すまでコミットの印が付かない）。新しい形で全部通った（coverage:check・test:dom 67 本・4757 件同じ・わざと壊す確認（mutation）44 通り・深い再帰のテスト）。コミット 8f1d78e を push した（田中さんの許可）。CI は run 52132312260 で成功。台帳 XR-066 の CppVisualizer の行も済みに直した。JavaVisualizer・PyVisualizer・GoVisualizer に写すことは台帳 XR-066（e720ed2 まで push 済み。それぞれのセッションで）

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）。push・公開は田中さんに確認を取ってから
2. 依頼元（agentic-coding-notes のセッション「台帳のXR-029・037の完了状況」）には SendMessage で報告済み。push・公開は田中さんに確かめてから
3. 途中の作業はない（HAR-043 まで済み・CI も成功）。次の作業は田中さんに聞く

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順

## 0'. 2026-12-14 のセッションの引継ぎ（スレッド（ADR-048）の段階 1 を始める前の「今の状態」。ずれ 2 つ（c897e39）は push していない。見出しは移す前のもの：（2026-12-14。関数を渡すアルゴリズムと <numeric>（ADR-045）。その前は同じ日の map の pair・構造体のキー（ADR-044）・0.1.15 の公開、deque（ADR-043）・0.1.14 の公開。それより前の項目は handoff-history.md の先頭））

### 今の状態

- **関数を渡すアルゴリズムと <numeric>（ADR-045。田中さん「すべて案の通りお願いします」）＝ コミット 85d0218・push していない**（確認：coverage は理由のない行 0、test:dom は 61 本・4331 件同じ、mutation は変わった 65 通りすべてを見つけた）。使えるもの：find_if・find_if_not・count_if・all_of・any_of・none_of・for_each・transform・remove_if・fill・copy・remove・unique・accumulate・iota・gcd・lcm（check.js の algo2Func・algoCallable・algoWritable、interpreter.js の algoRange・callAlgoFn・algo2Call、parse.js の numeric と `::` を Unsupported に）。渡した関数は site 'library' で呼ぶ。題材 54（g++・gdb と同じ）、compile-errors 11、ub 8、unsupported 8（algo_find_if.cpp を algo_copy_if.cpp に替えた）・cpp.test に関数へのポインタ、ADR-045 例 1〜3（直す前で落ちることを確かめた）、mutation 13 通り。gdb の道具は vector・deque でも読めないコンテナを飛ばす。ADR-030 例 1・ADR-038 例 4 の「まだ」の関数を stable_sort・copy_if に替えた（ADR の本文にも追記）。library-limits.json を classify で書き直した（関数 31・まだ 5）。同じ日に比較表を直した（agentic-coding-notes の 605be43。push しない）。比較表の「列の高階の処理」も直した（agentic-coding-notes の f25ec8f。push しない）。田中さん「おねがいします」で push・0.1.16 の公開を進め、**公開まで済んだ**：版のコミット 4df2b78（3 つの確認は通った）と 85d0218 を push、CI run 49203147938 success、Release cpp-interpreter-v0.1.16（compare-lib-release は 284 件のうち新しい題材 54 の 2 件だけが違う）、公開の run 49203940923 success（Pages の lib/c-・cpp-interpreter-0.1.16.js は 200 で dist/ と同じバイト、Pages のファイルで count_if・accumulate が動く）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）
- **vector の要素のデストラクタ（ADR-047。田中さん「要素のデストラクタが呼ばれない抜けをなおしてください」）＝ コミット cf68b8a（push していない）**。デストラクタを書いたクラスの vector・deque・queue・stack で、要素のデストラクタを libstdc++ と同じ時点・同じ順に呼ぶ（pop_back・clear・erase（元の最後の要素を壊す）・resize・スコープの終わり・領域の取り直し（reserve も）・insert／resize(n, x) の一時的な写し・deque の erase の端・写す代入／移す代入・値の引数・関数が返した使い捨て・vector のフィールド・グローバル）。あわせて直した前からの抜け：vector<C> v(n)・resize(n) で引数のないコンストラクタを呼ばない、for (C x : v) の x を壊さない、push_back(f()) の一時的なクラスの値を移さない、string・vector・map の使わない変数に g++ が言わない注意を出す。map の値に入れるのは「まだ」。題材 57（g++・gdb 90 件と同じ）、ADR-047 例 1〜4（直す前で落ちることを確かめた）、unsupported 2、cpp.test 3、わざと壊す確認 15 通り。確認：coverage は理由のない行 0、test:dom は 61 本・4331 件同じ、mutation は 169 通りすべて見つけた。文書（library 日英・README 日英・C++ マニュアル日英・開発計画・印 ADR-047・ADR-046 決定 11 の追記）も済み
- **スマートポインタと std::move（ADR-046。田中さん「おねがいします」）＝ 作ってコミットした。push していない**。エンジン（types・parse・check・interpreter・memory・c-debugger・notices・std-names・lang/c.js の label）、題材 55・56（g++・gdb と同じ）、compile-errors 20・unsupported 8・ub 9、ADR-046 例 1〜5（直す前で落ちることを確かめた）、cpp.test、わざと壊す確認（mutation）13 通り、gdb の道具（trace_states.py・state-changes.js）、library-limits.json（関数 32・まだ 4）。文書（library.md 日英・README 日英・C++ マニュアル日英・開発計画・反映済みの印 ADR-046）も直した。値はふつうのポインタ、HEAP の箱の見出しに `make_shared Item (use_count 2)`（画面の部品は変えない）。あわせて `p->size()`（string・vector を指すポインタ）と `new string("ab")` の誤ったエラーを直した。**3 つの確認（coverage・test:dom・mutation）を同時に流した**。coverage は 3 件落ちた：反映済みの印（流している途中で上げたため。今は通る）、`<memory>` だけで `int32_t` などが使えるのが g++ と違った（std-typedefs.js に memory を足して直した。今は通る）、ui-deep-recursion の時間切れ（同時に流した負荷とみる。未確認）。1 回目の test:dom は 61 本・4331 件すべて同じ（途中でソースを変えたので印は書かれず）、mutation は変わった 221 通りすべてを見つけた。流し直しで test:dom は同じ（印あり）、mutation は 6 通りすべて見つけた（印あり）。coverage は英語のマニュアルのコードの順を直したあと、理由のない行が 2 行出た（smartCall の守りの行は coverage-allowlist.json に理由を登録、数の move は cpp.test.js に g++ と比べるテストを足した）。流し直した coverage は理由のない行 0（印あり）。3 つの確認がそろったのでコミット aa2e7b7（push していない）。比較表は agentic-coding-notes の ce4d0ff（push しない）。push・0.1.17 の公開を田中さんに尋ねている。前からの抜け（デストラクタを書いたクラスの vector は要素のデストラクタを呼ばない。ADR-046 決定 11）を直すかも尋ねる。
- **map の pair・構造体のキー（ADR-044）＝ コミット 33360dd（engine）・271b48f（lib 0.1.15）を push、CI run 49190711224 success、Release cpp-interpreter-v0.1.15、公開の run 49191247816 success**（lib/c-・cpp-interpreter-0.1.15.js は 200）。台帳 XR-049 は agentic-coding-notes の cbc54cf、比較表は 605be43（どちらも push しない）

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）で、push していないものを確かめる（agentic-coding-notes は cbc54cf・605be43・f25ec8f などが push 前。いつもどおり push しない）。push・公開は田中さんに確認を取ってから
2. ADR-045 と 0.1.16 は公開まで済んだ（85d0218・4df2b78）。ADR-046・047 と 0.1.17 も公開まで済んだ（下の 3）
3. **ADR-046・ADR-047 と 0.1.17 は公開まで済んだ**（田中さん「進めてください」）：aa2e7b7・cf68b8a・fe79b07 を push（`4df2b78..fe79b07`）、CI run 49219973906 success、Release cpp-interpreter-v0.1.17（4 つ、対象 fe79b07。compare-lib-release は 290 件のうち新しい題材 55・56・57 の 6 件だけが違う）、公開の run 49220676113 success（Pages の lib/c-・cpp-interpreter-0.1.17.js は 200 で dist/ と同じバイト、0.1.16 も残る、C 版・C++ 版のサイトは 200、Pages のファイルで make_shared・make_unique・vector の要素のデストラクタが g++ と同じ出力）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）。agentic-coding-notes の比較表はスマートポインター済み（ce4d0ff。push しない）。**次**：下の 4（ずれ）と 5（スレッド）
4. **ずれ 2 つ（田中さん「おすすめの通りに進めてください」）＝ 直してコミットした（push していない）**：(1) gppTypeName を g++ の書き方に（`int (*)(int, int)`・`bool (*)()`）、sort の比べ方の関数・関数へのポインタの誤りを g++ と同じ文面に（too few／too many arguments to function・void value not ignored as it ought to be・invalid conversion … [-fpermissive]。check.js の comparator の fnEn）。テスト：cpp-compile-errors/sort_fn_*.cpp 4 本、ADR-045 例 4（追記）。(2) map の要素の説明に map の名前（memory.js の locate、`m[0].first.y`）、set・map に渡したキーの箱に引数の名前（interpreter.js の boxPlace・argName、`b.y`・`w.k.y`）。テスト：ADR-044 例 4（追記）。どちらの例も直す前で落ちることを確かめた。わざと壊す確認（mutation）に 4 通り（scripts/mutation-check.mjs）。ADR-044・045 に追記、library.md 日英の「次の版」に書いた。**確認**：test:dom は 61 本・4331 件同じ（印あり）、mutation は 197 通りすべて見つけた（印あり）。1 回目の coverage は下書きの ADR-048 を docs/adr に置いたため文書のテストで落ち（下書きを docs/drafts/ に移した）、理由のない行 2 行（argName のメンバーの形）が出たので ADR-044 例 4 に `s.count(w.k)` を足した。流し直しで coverage は理由のない行 0（同時に流したときは HAR-033 の画面のテストが負荷で時間切れ。単独で通った）、mutation は 84 通りすべて見つけた。**コミット c897e39（push していない）**。docs/drafts/ADR-048-threads.md はコミットしていない
5. **スレッド（ADR-048）＝ 田中さんが ★1〜★6 を勧める案（案 a）で決めた（2026-12-14「おすすめの通りに進めてください」）。実装はまだ**。下書きは docs/drafts/ADR-048-threads.md（ステータスは採用に書き換え済み。docs/adr/ に置くと、まだないファイルを指すので文書のテストが落ちる）。ずれのコミットのあと、段階 1（std::thread・join・detach・sleep_for・mutex・lock_guard・unique_lock・atomic）を作り始めるときに docs/adr/ へ移し、反映済みの印を ADR-048 に上げる。しくみは JavaVisualizer の threads.js（Threads・BLOCK・#block の入れ子の駆動役のエラー）・race.js（RaceDetector）を写し、CRecorder の土台を TrackingRecorder から共通コアの FlowRecorder に替える（flowStacks: true）
6. 台帳の「まだ」の項目：XR-001（学期後のマージ）・XR-009（ハーネスの共有の置き場、学期後）・XR-053（スレッド）

## 0'. 2026-12-14 のセッションの引継ぎ（ADR-045 の作業を始める前の「今の状態」。どれも済み。見出しは移す前のもの：（2026-12-14。deque（ADR-043）・0.1.14 の公開。その前は同じ日の multiset（ADR-042）・0.1.13 の公開。その前は同じ日の size_t（ADR-041）・0.1.12 の公開、unordered_map・unordered_set（ADR-040）・0.1.11 の公開。その前は 2026-12-13 の自分のクラスの範囲 for（ADR-039）・0.1.10 の公開））

- **deque（ADR-043。田中さん「お願いします」で XR-049 の残りを比較表の順に続けた）＝ コミット f050fea・cc60946（lib 0.1.14）を push**。決めたこと：型は vector に deque の印。要素の位置は deque ごとの「先頭の動かない番号」（`__c.lo`。iterators.js の dqLo・elemPtr・dqShift・dqInvalidate）から数え、push_front のあとも参照が同じ要素を指す。イテレーターは -D_GLIBCXX_DEBUG と同じ所で止める。途中の insert・erase は libstdc++ と同じく少ない側を動かす。あわせて `vector<int> w(v.begin(), v.end())` の誤った誤りを直し（動く）、`v == w` を「まだ」に。テスト：cpp-cases/52_deque（g++・gdb と同じ）、compile-errors 6、ub 9、unsupported 3、ADR-043 例 1〜3（直す前で落ちることを確かめた）、mutation 12 通り。文書：ADR-043・README 日英・C++ マニュアル日英・開発計画・印・library.md 日英（次の版）・library-limits.json。確認：3 つとも通った（coverage は理由のない行 0、test:dom は 61 本・4331 件同じ、mutation は変わった通りすべてを見つけた）。台帳 XR-049 に deque を書いた（agentic-coding-notes の 327953e。push していない）。田中さん「お願いします」で push・0.1.14 の公開の許可。版のコミット cc60946 と f050fea を push、CI run 49185933191 success、Release cpp-interpreter-v0.1.14 を作った（compare-lib-release は 280 件のうち新しい題材 52 の 2 件だけが違う）。公開の run 49186463741 success（lib/c-・cpp-interpreter-0.1.14.js は 200）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）。**次**：なし（下の ADR-044 へ）。
- **map の pair・構造体のキー（ADR-044。田中さん「進めてください」）＝ コミット済み・push していない**。前のセッションの残り 2 つを直した：(1) 比べ方を map・set の中から呼んだフレームに site 'library' を付け（interpreter.js の userLess・callClosure）、state-changes.js はそこからの戻りを「戻った」に数えない、(2) gdb の道具（trace_states.py の tree_index）は範囲 for の初期化前の参照の木をたどれないとき飛ばす。line-state は 140 本すべて通る。足したもの：`map<K, V, Cmp>` を誤った wrong number of template arguments から Unsupported に（parse.js）、`m[{1, 2, 3}]` は g++ と同じ no match for 'operator[]'（check.js）、compile-errors 3（map_key_no_less・map_key_no_less_find・map_brace_key_count）、ub 3、unsupported（map_cmp_type、subscript_brace を vector の v[{1}] に書き換え）、ADR-044 例 1〜3（直す前で落ちることを確かめた）、mutation 10 通り（あわせて parse.js の行が変わって古くなった可変長引数の通りを直した）。文書：ADR-044・印・README 日英・C++ マニュアル日英・開発計画・library.md 日英（次の版と制限の表）。台帳 XR-049 に 1 段落（agentic-coding-notes。コミット・push していない）。気づいた前からの違い：比べ方の中の未初期化の説明が `[0].y` という名前になる（set も同じ。ADR-044 決定 6）。2 回目の確認で見つけて直したもの：見逃した 3 通り（53 の names に {2, 5}・copy に足すキーを {2, 7} にして木の形が比べる順に出るように、find の ub を真ん中の見つからないキーに、近道の通りは line-state で見る）、理由のない行（hintPos の後半と mapCallUser の最後の throw は届かない守りとして allowlist に。rbtree.js の古い登録 3 件を外した）。確認：3 つとも通った（coverage は理由のない行 0、test:dom は 61 本・4331 件同じ、mutation は変わった 32 通りすべてを見つけた）。コミット 33360dd。田中さん「おねがいします」で push・0.1.15 の公開の許可。版のコミット 271b48f と 33360dd を push、CI run 49190711224 success、Release cpp-interpreter-v0.1.15 を作った（compare-lib-release は 282 件のうち新しい題材 53 の 2 件だけが違う）。公開の run 49191247816 success（lib/c-・cpp-interpreter-0.1.15.js は 200）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）。台帳 XR-049 は agentic-coding-notes の cbc54cf にコミットした（push しない）。**次**：なし（XR-049 の C++ の分はすべて済んだ。次に何をするかは田中さんに尋ねる）
- **multiset（ADR-042。田中さん「XR-049 の残りに進んでください」。比較表の順で multiset が先）＝ コミット 6aebad1（engine）・7e73a8c（lib 0.1.13）を田中さんの許可（「お願いします」）で push した。CI run 49178510532 success、Release cpp-interpreter-v0.1.13 を作った。公開の run 49179869611 success（lib/c-・cpp-interpreter-0.1.13.js は 200）。この公開の結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）**。決めたこと：型は set に `multi` の印、同じ値は同じ値の後ろ（_M_insert_equal）。**イテレーターは要素ごとの印（`__ids`。iterators.js の idsOf・ensureIds・spliceIds・cloneIds）で同じ値の要素を見分ける**。印は記録の写しにも写し、共通コアの写しの共有が見るよう数え上げに出る形。`auto r = s.insert(x);`（set）は「まだ」に直した。3 つの確認は通った。compare-lib-release は新しい題材 51 の 2 件だけが違う。台帳 XR-049 に multiset を書いた（agentic-coding-notes の e87f2e8。push していない）。**次**：田中さんの次の依頼を待つ（XR-049 の残りは deque・map の構造体のキー）
- **size_t・<stdint.h> の型（ADR-041）＝ コミット b6f75c3（engine）・8870af2（lib 0.1.12）を push。CI run 49168868300 success、Release cpp-interpreter-v0.1.12、公開の run 49169385996 success（lib/*-0.1.12.js は 200）。この公開の結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）**
- **unordered_map・unordered_set（ADR-040。台帳 XR-049 の残りの 1 つ目）＝ コミット e833371（engine）・4e50d2a（lib 0.1.11）を push し、CI run 49162613792 success、Release cpp-interpreter-v0.1.11、公開の run 49163120775 success（lib/c-・cpp-interpreter-0.1.11.js は 200。CLI は Release にだけ）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）。台帳 XR-049 に書いた（agentic-coding-notes の 0ff3954。push していない）。XR-049 の残りは deque・multiset・map の構造体のキー**
- **自分のクラスの範囲 for（ADR-039、台帳 XR-048 の C++ の 2 段目）＝ コミット `5733f35`・0.1.10 の版 `d2ac72b` を push 済み（田中さん「コミット・プッシュ・0.1.10 の公開をお願いします」）。CI は success（run 49117480889）。Release cpp-interpreter-v0.1.10 を作り、公開のワークフロー run 49122954094 も success、サイトの lib/c-interpreter-0.1.10.js・cpp-interpreter-0.1.10.js が 200 で返ることを確かめた（この引継ぎの書き換えは、次の作業のコミットと一緒に出す。HAR-028）**。作ったもの：範囲 for で begin()・end()・operator!=・operator*・operator++ を利用者の関数として g++・gdb と同じ順に呼ぶ（隠れた変数は lenv.hidden、コンパイラが作る式は noRecord）、単項の operator*・operator->、クラスの中のクラス（Range::Iter・外のクラスの private）・using・typedef、auto の戻り値。見つけて直した：const の参照を返す関数の結果への代入、C++ のポインタと整数の変換・void value の文面。まだ（Unsupported）：ふつうの関数の begin(r)・end(r)、デストラクタ・写すコンストラクタを書いたイテレーターのクラス、クラスの中の enum。3 つの確認：test:dom は 61 本・4331 件すべて同じ、わざと壊す確認（mutation）は 119 通りすべて見つけた（ADR-039 の 9 通りを足した）、coverage:check は通った（抜けに cpp-cases/47_range_throw.cpp・cpp-compile-errors/const_ref_deref.cpp・守りの行 1 つ）。3 つを同時に流すと ui-deep-recursion.test.js（HAR-033）がクリックの時間切れで落ちることがあった（単独では通る。重さのため。続くようなら HAR に）。compare-lib-release は 0.1.9 と 268 件のうち 4 件（新しい題材 46・47 だけ）違う。**台帳 XR-048 を done にした**（agentic-coding-notes のコミット `de765a4`。push していない）。**次**：田中さん「XR-049 の残りに進んでください」→ 尋ねて「unordered_map・unordered_set から」（田中さんが選んだ）。
- **イテレーター 1 段目（ADR-038、台帳 XR-048）＝ コミット `18c481a`・0.1.9 の版 `5b9e01a` を push 済み（田中さん「はい、コミット・push して 0.1.9 も出してください」）。CI は両方 success（run 49108515424・49110002800）。Release cpp-interpreter-v0.1.9 を作った。公開のワークフロー run 49110725980 も success、サイトの lib/c-interpreter-0.1.9.js・cpp-interpreter-0.1.9.js が 200 で返ることを確かめた（この引継ぎの書き換えは、次の作業のコミットと一緒に出す。HAR-028）**。test:dom は 6 本（11・18・35・36・40・42）が意図した違い（vector の要素を指すポインタ・参照が要素 `&students[0]` を指す、式の評価の表の `[object Object]` が `→v[0]`）。compare-lib-release は 0.1.8 と 46 件違う（45 番は 0.1.8 が Unsupported、ほかは `v.begin()` が値として評価されること・要素を指す target。出力・止まる所の数は同じ。範囲から作る priority_queue のイベントが 12 増える）＝ library.md の 0.1.9 の行に書いた。まだ扱わないもの：rbegin・範囲の insert・find_if など・文字を足した後の string のイテレーターの無効化・swap の前のイテレーター（Unsupported）。**次**：2 段目 ADR-039（自分のクラスの begin()/end() を範囲 for で）→ 台帳 XR-048
- **priority_queue・set の自分で書いた比べ方（ADR-036、田中さん「はい、比べ方と operator< の構造体から進めてください」）＝ コミット済み（`178cf56`）。田中さん「はい、コミット・push して 0.1.7 も出してください」：版を 0.1.7 にした（0.1.6 との比べ：違うのは 43_user_compare.cpp の 2 件（英語・日本語）だけ。全 260 件。3 つの確認は通った：test:dom 61 本・4331 件同じ。版上げは `148408b` にコミット。`0e4a588..148408b` を push、CI（run 49065879628）成功。build-lib --release で dist/ に 0.1.7 の 4 つ、Release `cpp-interpreter-v0.1.7`（4 つ、対象 `148408b`）を作った。公開の実行（run 49074217979）も成功：Pages の lib/ の `c-interpreter-0.1.7.js`・`cpp-interpreter-0.1.7.js` は dist/（＝Release）と同じバイト、0.1.6 も残っている。C 版・C++ 版のサイトも開ける。Pages から取った cpp-interpreter-0.1.7.js を Node で動かし、ADR-036 例 1 が g++ と同じ出力（`1:4 2:2 5:1 7:3 7`・`fig kiwi apple 8`）。**0.1.7 の公開まで済んだ**。**次**：表の次（イテレーター XR-048 → `<numeric>`・`<functional>` → スマートポインタ → スレッド XR-053 → ラベル・goto）。残り：ラムダの比べ方（decltype）・map の構造体のキー・1 行で複数の変数を宣言したときの比べる道具の並びの癖。この引継ぎの書き足しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）。済んだ手順：版上げのコミット → push → CI → build-lib --release → Release → 公開の実行 → Pages の確かめ）**：`operator<` を書いた構造体の要素（greater なら `operator>`）と、`operator()` を書いた比べ方の型。比べ方は本物と同じ回数・同じ順に呼ぶ（priority_queue はヒープの手順のまま＋動かした元を空に、set は新しい `src/engine/rbtree.js` で libstdc++ と同じ赤黒木の形。写すときも形を写す（memory.js））。g++ 13 は文字列リテラルだけの `{ }` を const char* の範囲として渡す（端を手がかりにしない）ことを gdb で見つけて合わせた。check.js の `userCompare`（誤りは g++ と同じ文面）。テストの道具 `firstGccError`（tests/tools/gcc-oracle.js）を、ヘッダーの中の誤りは前の `required from here` の行で比べるように広げた。テスト：`tests/cpp-cases/43_user_compare.cpp`（g++ の出力・gdb の状態 325 件以上が同じ）、`tests/cpp-compile-errors/cmp_*.cpp` 13 本、`tests/unsupported/cmp_*.cpp` 6 本・`decltype.cpp`・`subscript_brace.cpp`、ADR-036 例 1〜4（直す前は落ちることを確かめた）、ADR-034 例 5 を直した（追記）、動くようになった「まだ」のテスト adapter_custom_cmp・adapter_struct_elem を消した（git rm）。前からの抜けを直した：`pq.emplace(Node{3, 5})` を誤りと言っていた、`decltype`・`m[{1, 2}]` を構文エラーと言っていた →「まだ」。文書：library.md 日英（Known Limitations・次の版）・README 日英・マニュアル C++ 日英・開発計画・反映済みの印 ADR-036。わざと壊す確認（mutation）に 8 通り。1 回目の確認：test:dom 61 本・4331 件同じ。coverage:check の中の write-tracking.test.js と、わざと壊す確認（mutation）の前の harness.test.js が落ちた → (1) `greater<Task>` の比べ方の型を名前の文字列で使い回していて、同じプロセスの 2 回目の実行で前の実行の構造体を指していた（画面で実行し直すときも同じ）→ types.js の `comparatorType` を型そのもので使い回す。テストを足した、(2) push の行を書き換えたので壊し方の元の文を直した。2 回目：coverage:check が文書のテスト（消したファイルを引継ぎ・ADR-034 が指していた、引継ぎが 81 行）と赤黒木の削除の組み替えの未通過で落ち、わざと壊す確認（mutation）は erase の比べる順を見逃した → 引継ぎの古い 3 項目を handoff-history.md へ移した、43 に左右に子のある節を消す場面を足した、乱数の insert・erase・count を g++ と比べる `tests/rbtree.test.js`（4 通り）を足した、`prev` の届かない 3 行に理由を登録した。**3 つの確認は通った**（coverage:check 理由のない行 0、test:dom 61 本・4331 件同じ、わざと壊す確認（mutation）は足した壊し方まで全部見つけた）。**コミットは田中さんの返事待ち**。**次**：確認の結果を見て田中さんに報告し、コミット・push・0.1.7 を出すかを尋ねる。残り：map の構造体のキー・ラムダの比べ方（decltype）は「まだ」のまま
- **queue・stack・priority_queue・set（ADR-034、田中さん「進めてください」＝引継ぎの「次」の表の順）＝ コミット済み（`37b5163`）。田中さん「はい、コミット・push して 0.1.5 も出してください」：版を 0.1.5 にして `f5ea545` にコミット（0.1.4 との違いは 41_queue_stack_set.cpp・44_queue_bfs.cpp の 4 件だけ。全 256 件。3 つの確認は通った：test:dom 61 本・4331 件同じ）。`25b4d12..f5ea545` を push、CI（run 49053886173）成功。`build-lib --release` で dist/ に 0.1.5 の 4 つ、Release `cpp-interpreter-v0.1.5`（4 つ、対象 `f5ea545`）を作った。公開の実行（run 49054202007）も成功：Pages の lib/ の `c-interpreter-0.1.5.js`・`cpp-interpreter-0.1.5.js` は dist/（＝Release）と同じバイト、0.1.4 も残っている。C 版・C++ 版のサイトも開け、C++ 版にサンプル「queue / stack (BFS, DFS)」が入っている。Pages の cpp-interpreter-0.1.5.js を Node で import して priority_queue のプログラムが動く（5）。**0.1.5 の公開まで済んだ**。**次**：確認待ちの (1) 構造化束縛の宣言、(2) 自分で書いた比べ方・operator< の構造体の要素を田中さんに尋ねる。そのあと表の次（イテレーター XR-048 → `<numeric>`・`<functional>` → スマートポインタ → スレッド XR-053 → ラベル・goto）。この引継ぎの書き足しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）**：`<queue>`・`<stack>`・`<set>`・`<functional>`。値は vector と同じ並び（型に `adapter` の印。types.js の `adapterType`・`isAdapter`）、並びは本物の中身の順（priority_queue は stdsort.js の `pushHeap`・`popHeap`・`makeHeap` で libstdc++ と同じ。gdb と一致）。`less`・`greater`。空の pop・top は未定義動作。g++ と同じエラー（`adapter_*.cpp` 21 本）、まだのもの（`tests/unsupported/adapter_*.cpp` 9 本）、ub.test.js に 8 つ、ADR-034 例 1〜5（直す前は 5 つとも落ちることを確かめた）、`tests/cpp-cases/41_queue_stack_set.cpp`（g++ の出力・gdb の状態 95 件とも同じ）、サンプル `samples/cpp/44_queue_bfs.cpp`（BFS・DFS。g++・gdb と同じ。`vector<bool>` は gdb の側が読めないので `vector<int>`）。gdb の側（trace_states.py）は libstdc++ の表示の仕組みで queue などを読む。見つけて直した前からの食い違い：範囲 for の `{ … }`（`for (int x : {1, 2})`）を誤りと言っていた →「まだ対応していません」（`tests/unsupported/range_for_brace.cpp`）。文書：library.md 日英（Known Limitations・値の JSON・数え上げ・変更の記録の「次の版」）・README 日英・C++ のマニュアル日英・開発計画・反映済みの印 ADR-034。わざと壊す確認に 11 通り。3 つの確認は通った：coverage:check（理由のない行 0。1 回目にマニュアルのサンプルの数 34 → 35 と、理由のない 5 行が出たので、`adapter_ctor_int.cpp`・adapter_range_other（まだのもの）・41 番の `vector<set<int>>` を足し、守りの 1 行を登録した。別の vector の範囲から作るのは「まだ」にした）・test:dom（60 本・4260 件すべて同じ。新しいサンプル 44_queue_bfs は比べる相手なし）・わざと壊す確認（mutation）（115 通りすべて見つけた。1 回目は同時に流した負荷で ui-deep-recursion が時間切れ）。画面の部品は変えていないので check-siblings は流していない。**確認待ち**：(1) 範囲 for の外の構造化束縛の宣言 `auto [d, u] = pq.top();` を動かすか（今は「まだ」のまま）、(2) 自分で書いた比べ方・`operator<` の構造体の要素を次に足すか、**気づいている違い**：`int &r = q.front(); q.pop();` のあとの `r` を止めない（ADR-034 の決定 7）。台帳 XR-049 の C++ の分は、agentic-coding-notes のセッションが書く
- **pair（ADR-033、田中さん「残りは表の順番どおり pair から進めてください」）と HAR-042（田中さん「check-siblings の片付けも直してください」）＝ コミット・push・0.1.4 の公開まで済んだ**：pair：`pair<A, B>`・`make_pair`・比べる演算・`sort`・`max`・`min`・`swap`・式の中の `{ }`（return・代入・引数・push_back。数の `{}` は 0）・`emplace_back`・`pair<const K, V>`（map の要素の型）。テスト：`tests/cpp-cases/40_pair.cpp`（g++・gdb）、`tests/cpp-compile-errors/` の pair_ 14 本・brace_ 2 本、`tests/unsupported/` の pair_ 5 本・brace_stream、ADR-033 例 1〜4（直す前は落ちる）。文書：README 日英・C++ のマニュアル日英・library.md 日英（Known Limitations・数え上げ・変更の記録の「次の版」）・開発計画・反映済みの印 ADR-033。HAR-042：check-siblings の作業ツリーの名前にプロセスの番号を入れ、起動のときに各リポジトリと /tmp の前の回の残りを片付ける（実際に偽の残りで確かめた）。3 つの確認：coverage:check（理由のない行 0）・test:dom（60 本・4260 件すべて同じ）・mutation:check（71 通り）、画面の比べ `--all`（6 言語とも違い 0）。coverage:check が「古い登録 1 件（C の「{ … } は宣言の初期化だけで使えます」）」を知らせた：次の作業のときに `tests/coverage-allowlist.json` から外す。push したもの：`d428be4`・`320bcea`・`1dde32d`（pair と HAR-042）・`25b4d12`（0.1.4）。田中さん「はい、push して 0.1.4 も出してください」：版を 0.1.4 にした（version.js・README 日英・library.md 日英（変更の記録の 0.1.4 の行・「0.1.4 から使える」）・lib/example.html・src/lib の 2 つ。コミットしていない）。`tests/coverage-allowlist.json` の古い登録 1 件も外した。0.1.3 との違い（compare-lib-release）は 40_pair.cpp の 2 件だけ（全 252 件）。版上げを `25b4d12` にコミットし（3 つの確認は通った）、`d428be4`〜`25b4d12` の 4 つを push した（田中さん「そのまま公開まで進めてください」）。`build-lib --release` で dist/ に 0.1.4 の 4 つを作った。push の CI（run 49047546381）は成功。Release `cpp-interpreter-v0.1.4`（4 つのファイル、対象 `25b4d12`）を作った。公開の実行（run 49048555497）も成功：Pages の lib/ の `c-interpreter-0.1.4.js`・`cpp-interpreter-0.1.4.js` は Release・dist/ と同じバイト（CLI の 2 つは前の版と同じく Release だけ。Release の 4 つは dist/ と同じ）。0.1.2・0.1.3 も残っている。C 版・C++ 版のサイトも開ける。**0.1.4 の公開まで済んだ**。この引継ぎの書き足しはコミットしていない（次の作業のコミットと一緒に出す。HAR-028）。**次**：表の次（`queue`・`stack`・`priority_queue`・`set`。XR-049。`auto [d, u] = pq.top();` の構造化束縛の宣言もそこで決める）→ イテレーター（XR-048）→ `<numeric>`・`<functional>` → スマートポインタ → スレッド（XR-053）→ ラベル・`goto`。台帳は変えていない（agentic-coding-notes のセッションが書く。XR-049 の C++ の pair が済んだことを伝える）
- **インタープリター単体 0.1.1（田中さん「ほかの抜けも直してから 0.1.1 をまとめて出してください」、2026-12-12）＝ push・Release・公開まで済み**：コミット `808bd77`（ADR-029：範囲 for の構造化束縛、台帳 XR-054。ADR-030：本物にある標準の関数・auto のイテレーター・例外の変数・FILE・... の関数・可変個のテンプレートを Unsupported、map のキーの書き換えを CompileError）。確認：coverage:check（理由のない行 0）・test:dom（60 本・4260 件同じ）・mutation:check（すべて見つけた）。push の CI（run 48879317127）成功。Release `cpp-interpreter-v0.1.1`（4 つのファイル）。公開（run 48880453437）成功：Pages の `lib/` に 0.1.1 と最新の URL（中身は 0.1.1）、0.1.0 も残っている。example.html をブラウザで開いてエラーなし（c-interpreter 0.1.1 と出る）。前の版との比べ：違うのは新しい構造化束縛のケースだけ（246 件中 2 件）。台帳 XR-054 は done（agentic-coding-notes `e89af9e`、push 済み）。XR-052 は `...` を動かすことが残るので open。公開の結果はこの引継ぎだけに書いた（コミットしていない。次の作業のコミットと一緒に出す。HAR-028）。PyVisualizer の multilang-plan.md の 8 節に「言語に固有の例（C・C++）」と「気をつけること」を足した（田中さん「この案のとおりで書き込んでコミットしてください」。PyVisualizer `c85e831`、そのファイルだけをコミット。ほかのセッションの変更 3 つは入れていない。田中さん「はい、push してください」で push 済み（596fc04..c85e831。文書だけ）。次：田中さんの次の依頼を待つ（XR-052 の `...` を動かすことは依頼されていない）
- **CLAUDE.md に「共通コア・JS のエンジンのタグを上げる依頼」の決まりを入れた（2026-12-08、田中さんが jsinterpreter-lezer-fe のセッションで決めた文面を、このセッションで田中さんが了承）＝ push 済み（`35ab202`。決まりどおり jsinterpreter-lezer-fe が田中さんの許可で push した。文書だけなので CI は走っていない）**：「他のリポジトリの参照と更新」の後。4 つのリポジトリで同じ文面（CI のファイル名だけ ci.yml に合わせた）。これからは、jsinterpreter-lezer からのタグ上げの依頼は、コミットまで田中さんに尋ねずに進める（共通コアが変わるときは古いタグと新しいタグで止まり方を比べる。test:dom も流して結果を返す）
- **台帳 XR-042（田中さんの依頼「XR-042 を直してください」、2026-12-08。HAR-041）＝ 直した・push 済み（`db78139`、利用者の許可。push の CI 47984722189 成功）**：`commit-gate.py` が画面の作業ブランチのタグの一覧を見るだけの形（`tag --sort=…`・`--contains HEAD` など）をタグを作る形と取り違えて止めていた（GoVisualizer の HAR-023 で見つかった）。GoVisualizer の `7c1d26d` の `tag_creates` をそのまま写した。テスト 1 つ（直す前の hook で失敗を確かめた）・わざと壊す確認 2 通り・HAR-041・表。hook・文書のテスト、coverage:check（1 回目は画面のテスト ui-deep-recursion が負荷で時間切れ、流し直して通った）、わざと壊す確認 40 通りが通り、コミットした。台帳 XR-042 の CppVisualizer の行を「直した」にしてコミットした（agentic-coding-notes `38ba4da`。こちらからは push していない。ほかのセッションがその上に XR-037・XR-042 のコミットを足して `e273bd2` まで push したとき、`38ba4da` と XR-037 の 3 つも一緒に出た。XR-042 は `e273bd2` で「すべて済み」。台帳に push していないものはない）。Java・Python・JSInterpreter への写しはそれぞれのセッション
- **JS のエンジン・共通コアのタグ上げ（JSInterpreter-lezer のセッション jsinterpreter-lezer-fe からの依頼 2 回、田中さんの了承、2026-12-08）＝ 済み・push 済み**：(1) `INTERP_LEZER_REF` を `multilang-lezer-2026.12.08.2`（838922b）に（`07f940d`、push の CI 47967703538 成功）。(2) `INTERP_CORE_REF` を `multilang-core-2026.12.08`（b5d2906）、`INTERP_LEZER_REF` を `.12.08.3`（4bf89d8）に（`bb9229b`、push の CI 47979250594 成功）。CLAUDE.md の「最新」も。共通コアの違いは `trace-debugger.js` だけ（humanStep の呼び出しを積む順・ExecutionError が利用者のコードを呼ばない）なので、古い 12.07 の `trace-debugger.js` を取り出し、同じトレースから humanStep の止まる所とエラーの文面を比べた：122 本とエラーで止まる 8 本ですべて同じ。C・C++ の画面は変わらないので公開し直していない（公開ページは 07f940d・共通コア 12.07 のまま）。台帳 XR-037 の 2 行は、1 行目 `88c29e3` はほかのセッションの push で出た、2 行目 `87247eb` は依頼どおり push しない（向こうのセッションが 4 つそろえてまとめて push する）。jsinterpreter-lezer-fe に結果を返した
- **台帳 XR-037（利用者の依頼「XR-037 を進めてください」、2026-12-08）＝ 済み・push 済み（`b48bda0`、利用者の許可。push の CI 47956819149 成功）・公開済み（利用者の許可、2026-12-08。07f940d。公開の手動の実行 47970260332 成功。公開ページの C 版 2 本・C++ 版 4 本を実行して最後まで進め、12 タブすべてでブラウザのエラー 0 件。`pair<int, string>`・`map<string, int>`・`Stack<int>`・`maxOf<double>` が `<>` ごと出ることを確かめた）**：CI の参照を共通コア `multilang-core-2026.12.07`・JS のエンジン `multilang-lezer-2026.12.08`（新しく `INTERP_LEZER_REF`。`../JSInterpreter-lezer` に取って `npm ci` してから画面の `build:interp`。PyVisualizer の `d647a0e` と同じ形。`INTERP_MASTER_REF` は残した）・画面 `multilang-2026.12.07.3` に上げた。CLAUDE.md の「最新」、`tests/harness.test.js`（4 つのタグと手順の順）、`doctor`（`../JSInterpreter-lezer`）。確かめた：共通コア 12.04 → 12.07 で 122 本のトレースが同じ、4 つのタグだけのきれいな作業ツリーで CI と同じ手順（coverage:check まで）が通る、手元の coverage:check・わざと壊す確認。C・C++ の画面の変わり目はヒートマップ（`bebc727`）と `<>` の表示（`ccb5ae2`）。途中で、文書のテストが git の無視する `tests/.cache` を取ってきたばかりの作業ツリーで「ない」とする穴を直した（HAR-039 の追記 2）。画面のテストの時間切れ（`ui-deep-recursion`・`ui-exprtrace`）が負荷の下で 1 度ずつ（単独では通る）。台帳 XR-037 に済みを書いた（agentic-coding-notes `c88ac9d`。別のセッションの `56015aa` と一緒に push した。**そのとき、許可のあとに別のセッションが足した `37c160b`（XR-041）も出ていった**（確かめるコマンドと push を同時に流した）。利用者に伝えた → HAR-040：共有のリポジトリのブランチの push は `push origin <コミット>:main` の名指しだけを通す（`command-guard.py`・テスト・わざと壊す確認 2 通り・CLAUDE.md・表）。**コミットの前**：前のセッションの確認は終わらずに止まっていた。2026-12-08 に、JSInterpreter-lezer でほかのセッションのループが動いているので、利用者の了承を取って負荷を抑える形（coverage:check のあと、わざと壊す確認を `CPPV_MUTATION_JOBS=1` で 1 本ずつ。同時に流さない）で流し直した。coverage:check は通った。わざと壊す確認は「壊す前から tests/harness.test.js が失敗」で止まった（名前だけのタグの push の例が、/tmp の作業ツリーでは隣に ../JSVisualizer-multilang がなく止められた）。テストの中でタグ付きの一時的なリポジトリを作る形に直し（HAR-040 の追記）、両方の場所で 40 件が通ることを確かめた。coverage:check・わざと壊す確認（38 通りすべて検出）を同じ形で流し直して通り、利用者の許可でコミットし、push した（`00e46bc`、利用者の許可。push の CI 47962983386 成功）。次：XR-037 の画面の公開を利用者に聞く。XR-037 の公開もまだ聞いていない）
- **台帳 XR-038（利用者の依頼「XR-038 から進めてください」、2026-12-08。HAR-039）＝ 済み・push 済み（`d9e451c`、利用者の許可）。push の CI 47951184538 は失敗 → 直した**：CI は画面を古いタグで取ってくるので、`tests/siblings.test.js` の「印の JS のエンジンが build:interp の読むリポジトリ」が落ちた。画面がブランチにあるときだけ確かめるように直し、HAR-039 に追記した。coverage:check・わざと壊す確認は通り、コミットして push した（`ce784b2`、利用者の許可。push の CI 47952085608 成功）。：JSInterpreter の HAR-005 を写し戻した。`check-siblings.mjs` を作り直した（6 つの言語・認めた違いの一覧 `scripts/siblings-accepted.json`・`--accept <言語>=<理由>`・JS の相手は相手のタグの `build:interp` のエンジン・前のタグにないサンプル・HAR-015 の選び方と `--all` は残した）、`scripts/lib/siblings.mjs`、`harness-stamp.mjs` の `also`（印の対象に `../JSInterpreter-lezer` の `src/engine`・`src/core` と一覧）、`commit-gate.py` の文言、`tests/siblings.test.js`（7 件）、わざと壊す確認に 7 通り、古い `js-dom-compare.mjs`・`site-dom-compare.mjs` を消し、`tests/docs.test.js` に後で消したファイルの一覧（`removed`）、HAR-039・`docs/harness/README.md`・CLAUDE.md。流した結果：`multilang-2026.12.05` と比べると C・C++ の 60 本すべてが違う（ヒートマップ `bebc727`・`36_map`/`43_templates` は `<>` のエスケープ `ccb5ae2`）→ 理由を付けて一覧に入れ、流し直して通った。`--all`（相手 `multilang-2026.12.07.3`）は 6 つの言語・214 本すべて違いなし、約 10 分で印を書いた。ゲート：coverage:check（行 99.7%）・わざと壊す確認（変わった通りすべて検出）。台帳 XR-038 に済みを書いた（agentic-coding-notes `5567752`、利用者の許可を取って別のセッションの `e4084a7` と一緒に push 済み。PyVisualizer の文言が残るので「まだ」のまま、repos に PyVisualizer を足した。）。この引継ぎの更新はコミットしていない（HAR-028）。次は XR-037（CI の画面のタグを上げる。C・C++ の画面の違いは上の 2 つだけと分かっている）
- **台帳 XR-034（利用者の依頼「XR-034 を進めて」、2026-12-07。HAR-036）＝ 済み・push 済み（`3b308c5`。push の CI 47722934813 成功）**：わざと壊す確認（mutation）の印を通りごと（壊し方＋壊すファイル＋テストのファイルのハッシュ。文書は鍵に入れない）にし、`npm run mutation:check` はふだん変わった通りだけ、`-- --all` で全部（印に `fullAt`）、`--status [ファイル…]` で関わる通りのまだのもの。`commit-gate.py` は関わる通りの印だけを照らし合わせる（`src/` も壊すファイルなら関わる）。`handoff-show.py` は全部を流してから 1 日以上たったら知らせる。`harness-stamp.mjs` から `mutation` を外した。テスト 4 つ（`tests/harness.test.js`。36 件すべて通る）・わざと壊す確認に 6 通り（6 通りすべて検出）。HAR-036・`docs/harness/README.md`・CLAUDE.md のルーチン。ゲート：全部の通り 131 通りすべて検出（4 つ並べて 6 分 35 秒。`fullAt` を書いた）・coverage:check 通過（行 99.7%。1 回目はわざと壊す確認と並べた負荷で `tests/ui-deep-recursion.test.js` が時間切れ、単独で流し直して通った）。台帳 XR-034 に進み具合を書いた（agentic-coding-notes `669253f`。別のセッションの `8b63cc3` と一緒に、利用者の許可を取って push 済み）。この引継ぎの更新はコミットしていない（HAR-028）。**写しも済み（2026-12-07）**：JSInterpreter（feature/js-lezer、`bc59ef0`）・GoVisualizer（Go の HAR-017、`5c0efab`）・PyVisualizer（Py の HAR-015、`ebd3ee4`）・JavaVisualizer（Java の HAR-017、`ed939b3`）。Go・Python・Java の CI は成功。JSInterpreter の CI は、XR-034 の前から続く 2 つのテストの失敗で落ちている（写しとは関わらない）。台帳 XR-034 を `done` にした（agentic-coding-notes `d706844`。JSInterpreter のセッションが自分のコミット `09f70be`・`5708478` と一緒に push 済み。JSInterpreter の CI の 2 つの失敗と残った作業ツリーは、そのセッションが直した（JS の HAR-004））。
- **HAR-037（利用者の依頼「調べてください」、2026-12-07。台帳 XR-035）＝ 直した・コミットした**：JSInterpreter の HAR-004 の呼びかけを調べた。`/tmp/cppv-mutation-*` が 4 つ残っていた（止めるとき `node --test` の親だけを止め、子が消した作業ツリーに `tests/.cache/` を書いて作り直していた）。`mutation-check.mjs` をグループごと止める形（`spawnGroup`・`killGroup`）にし、起動のときに前の回の残りを片付ける（`staleMutationDirs`）。テスト 2 つ・わざと壊す確認に 2 通り（既定の流し方で 34 通りすべて検出、3 分半。4 つが片付き、新しい残りなし）。`NODE_V8_COVERAGE` の件は当たらない（本物は gcc・gdb）。台帳 XR-035 を立てた（Go・Python・Java はどちらもまだ、JS は片付けだけ済み。agentic-coding-notes、まだコミットしていない）。**coverage:check が通らなかったわけと直し（利用者が案を選んだ）**：画面の作業ブランチ（JSInterpreter の Phase 5 の 5-2、JSVisualizer の `a88ca48`）で JS の言語プロファイルが新しいエンジンの `describeValue`・`flowOf` を読むようになり、こちらのビルドの JS のエンジンの代わり（stub、`scripts/build.mjs`）にその 2 つがなくてビルドが落ちた。stub に何もしない 2 つを足した（C・C++ の表示は変わらない）。CI はタグを使うので今は通るが、画面のタグを上げたときにも要る。test:dom は比べる相手（HEAD）のビルドも同じ理由で落ちたので、比べる相手をビルドできないときだけ今の `build.mjs` でビルドし直す形にした（HAR-038）。ゲート：coverage:check 通過（行 99.7%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認（既定で変わった通りなし。HAR-037 の分は先に 34 通りすべて検出）。HAR-037・038 と build.mjs の直しをコミット（`8bf254a`）、台帳 XR-035 もコミット（agentic-coding-notes `f99559b`。JSInterpreter のセッションの進み具合の行を含む）。どちらも利用者の許可を取って push 済み（push の CI 47752424204 成功）。**残り**：Go・Python・Java の写し（それぞれのセッションで。JS は済み）
- **HAR-038 の追記（利用者が選んだ、2026-12-07）＝ 済み・push 済み（`aae21af`、push の CI 47755357309 成功）**：JSInterpreter の Phase 5 の 5-3 で、JS の言語プロファイルがエンジンから読む名前がまた増えるかもしれないので、stub の名前を手で書かず、画面のソースが `interpreter.bundle.js` から import する名前を集めて出す形（`build.mjs` の `engineStub`）にした。テスト 1 つ・わざと壊す確認に 2 通り。ゲート：test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認（36 通りすべて検出）・coverage:check 通過（1・2 回目は JSInterpreter のセッションのわざと壊す確認と重なった負荷で画面のテストが時間切れ。それが終わってから通った）。台帳：XR-036 は JSInterpreter のセッションが先に立てていた（`XR-036-js-engine-stub-exports.md`、まだコミットされていない）ので、こちらで立てた同じ番号のものは取り下げた（push 前のコミットを取り消した）。写しの指示（XR-035・XR-036 をまとめて、名前を集める形で）は利用者に渡した。**写しも済み（2026-12-07）**：GoVisualizer（HAR-018・019、`40e0f12`）・PyVisualizer（HAR-016・017、`9934c62`）・JavaVisualizer（HAR-018・019、`148a58d`）。3 つとも push の CI 成功・`/tmp` に残りなし。台帳 XR-035・XR-036 を `done` にしてコミットした（agentic-coding-notes `0e6f73c`。JSInterpreter のセッションが自分のコミット `82c0c0d`・`4369d05` と一緒に push 済み）。**次**：利用者に次の作業を相談する
- **const を指すポインタを const を指さないポインタに入れること（利用者が選んだ、2026-12-05。ADR-027）＝ 済み・push 済み（`d97f8b7`）・公開済み（push の CI 47515976320・公開の手動の実行 47515979573 とも成功）**：初期化・代入・引数・return で、const を指すポインタ（ADR-026 の `pointeeConst`）を const を指さないポインタに入れたら止める（C は gcc の警告 `… discards 'const' qualifier from pointer target type`、C++ は g++ の `invalid conversion from 'const int*' to 'int*' [-fpermissive]`）。入れる先の const は宣言から分かるときだけ確かめる（`convertible` の `toConst`。`initializer`・`knownConst`・`paramConst`・標準ライブラリの `CONST_PARAMS`・関数の戻り値の `retConst`）。vector の要素・関数へのポインタの呼び出しなどは確かめない（型に const の印がないので、止めすぎを避ける）。テスト：`tests/stricter/const_discard_*.c` 6 本（gcc の警告と一致）・`tests/cpp-compile-errors/const_discard_*.cpp` 4 本（g++ と一致）、`tests/cases/25_const_pointers.c` に strcpy・strcmp・const への代入・キャストを足した（gcc・gdb と一致）、ADR-027 例 1〜4（1〜3 は直す前に失敗、4 は止めすぎない確かめ）。わざと壊す確認に 3 通り（1 通りを例 4 が見逃したので、例 4 に代入を足した）。ADR-027・開発計画書・C のマニュアル（日英。コンパイルエラーの例に const）・印を ADR-027 に。まだ：C++ の `strchr` の const の多重定義、C++ の文字列リテラル → `char *`。ゲート：test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 125 通りすべて検出・coverage:check（行 99.7%。1 回目に `binaryType` の `*`・`/` の誤りの行が通っていないと出た。HEAD でもどのテストも通っていなかった（前回は V8 の測り方のぶれで通ったと数えられた）ので、`tests/compile-errors/pointer_multiply.c` を足した）。この公開の結果を書いた引継ぎはまだコミットしていない（文書だけのコミットは次の作業と一緒に出す。HAR-028）。const の残り（関数へのポインタの呼び出し・vector・map の要素・2 段以上のポインタ・const を指すポインタを返す関数の戻り値・C++ の `strchr` などの const の多重定義・C++ の文字列リテラル → `char *`）は、利用者の判断で残したままにする（2026-12-05）。マニュアル（C・C++ の日英）の「本物と表示が違うところ」に、確かめずに通すものとして書いた（利用者の依頼でコミット・push・公開した：`0dca46f`、push の CI 47516833565・公開の手動の実行 47516837560 とも成功。最初に公開の手動の実行を古いコミットで始めてしまい、取り消した（47516774408））。この結果を書いた引継ぎはまだコミットしていない（HAR-028）。**次**：利用者に次の作業を相談する（このセッションはここで終わり）
- **const へのポインタの指す先（利用者が選んだ、2026-12-05。ADR-026）＝ 済み・push 済み（`ca852b1`）・公開済み（push の CI 47493171166・公開の手動の実行 47493173481 とも成功）**：宣言の const の印から、ポインタの式の指す先が const かをたどる（`check.js` の `constBase`・`pointeeConst`。型には印を足さない）。`*p`・`p[i]`・`p->x`・`(*p).x` への代入・`++`、`p->f()`（const でないメンバー関数）、`int &r = *p`、`cin >> *p` を gcc・g++ と同じ文面で止める。フィールドの `const char *name` にも印（`parse.js`・`types.js`）。`int *const p`（ポインタそのものが const。`selfConst`）への代入も止める。場所の書き方は `*p`（g++ は `* p`）・`*(p + 8)`・`*(a + (sizetype)((long unsigned int)i * 4))`・`p[i + 1]` の形まで gcc に合わせた（ほかの添字の式は合わせていない）。テスト：`tests/compile-errors/const_pointer_*.c` 9 本・`tests/cpp-compile-errors/const_pointer_*.cpp` 5 本（gcc・g++ と一致）、`tests/cases/25_const_pointers.c`（gcc の出力・gdb の状態と一致）、ADR-026 例 1〜4（直す前に 4 つとも失敗）。わざと壊す確認に 3 通り（3 通りだけ流して全部検出）。ADR-026・開発計画書・印を ADR-026 に。まだ確かめないもの：`const int *` → `int *`（gcc は警告・g++ はエラー）、const を返す関数の戻り値の先。ゲート：coverage:check（行 99.7%。1 回目は 3 つ同時の負荷で `ui-deep-recursion` が時間切れ、単独で流し直すと `constBase` の `+`・`-` と gcc に合わせていない添字の行にテストがなく、`const_pointer_offset.c` と ADR-026 例 1 の `a[n - 1 - i]` を足し、届かない守りの行を消した）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 122 通りすべて検出。この公開の結果を書いた引継ぎはまだコミットしていない（文書だけのコミットは次の作業と一緒に出す。HAR-028）。**次**：候補の `const int *` → `int *`（gcc は警告で `tests/stricter/` の扱い・g++ はエラー）を利用者に相談する
- **const の string・vector・map・クラスのオブジェクト（利用者が const の残りから「const の string・vector・クラス」を選んだ、2026-12-05。ADR-025）＝ 済み・push 済み（`223c8db`）・公開済み（push の CI 47490438476・公開の手動の実行 47490532851 とも成功）**：const のオブジェクト（ADR-024 の `readOnly` に、const の vector・文字列の要素と `at`・`front`・`back`・map の `at` を足した）で、const でないメンバー関数・演算子（`passing 'const P' as 'this' argument discards qualifiers [-fpermissive]`・`no match for 'operator+' (operand types are 'const Vec' and 'Vec')`）、string の `push_back`・`pop_back`・`clear`・`append`・`+=`・`=`、vector の `push_back`・`pop_back`・`clear`・`resize`・`v[i] =`・`at`・`front`・`back`、map の `[ ]`・`erase`・`clear`・`at`、const でない参照（引数・変数・範囲 for）に結び付けること、`for (auto &x : v)` の x を const の参照に、`getline`・`swap`・`cin >>`・`sort`・`reverse` を g++ と同じ文面で止める。メンバー関数の宣言に const の印（`parse.js` の protos、`ov.isConst`）。`int get()` と `int get() const` の多重定義は「まだ対応していません」。**見つけて直したもの**：関数の中の `string &r = s;` を式と読んでいた（`parse.js`）、フィールドの vector の範囲 for で要素をオブジェクトの箱から数えていた（`interpreter.js` の `forOf`。要素 2 つ以上で実行時エラー。HEAD でも起きることを確かめた）、`const P r{};`・`const int a[3]{…}` の const を落としていた。テスト：`tests/cpp-compile-errors/const_*.cpp` 23 本（g++ と一致）、`tests/cpp-cases/37_const_objects.cpp`（g++ の出力・gdb の状態と一致）、ADR-025 例 1〜4（直す前に 4 つとも失敗を確かめた）、`tests/cpp.test.js` に 2 つ（sort・reverse、const の多重定義）。わざと壊す確認に 3 通り（3 通りだけ流して全部検出）。ADR-025・開発計画書・マニュアル（日英。const のメンバー関数の説明と「まだ使えないもの」）・印を ADR-025 に。まだ確かめないもの：const へのポインタの指す先（`const P *q` の `q->set(2)`・`*p = 2`）、`const int *` → `int *`。ゲート：coverage:check（行 99.6%。1 回目に `operandQuoted` の 1 行にテストがなく、`const_string_assign_var.cpp` を足した）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 119 通りすべて検出。1 回目の 3 つ同時の実行は、バックグラウンドの殻が先に終わって途中で切れ、古い test:dom がポートをふさいで 2 回目の test:dom が落ちた（古いプロセスと一時的な作業ツリーを片付けて流し直した）。この公開の結果を書いた引継ぎはまだコミットしていない（文書だけのコミットは次の作業と一緒に出す。HAR-028）。**次**：const へのポインタの指す先（`const P *q` の `q->set(2)`・`*p = 2`）・`const int *` → `int *` を候補として利用者に相談する
- **const への代入を止める（利用者が「const の変数への代入から」を選んだ、2026-12-05。ADR-024）＝ 済み・push 済み（`bc70447`）・公開済み（push の CI 47486827703・公開の手動の実行 47486830694 とも成功）**：代入・`++`・`--` の左辺が const の変数・引数（ポインタとポインタの配列は除く）・const の参照・const のオブジェクトのフィールド・const のメンバー関数の中の自分のフィールド・その配列の要素なら、gcc・g++ と同じ文面で止める（`check.js` の `readOnly`・`gccText`）。テスト：`tests/compile-errors/const_*.c` 4 つ・`tests/cpp-compile-errors/const_*.cpp` 4 つ（gcc・g++ と一致）、ADR-024 例 1〜4（1・2・4 は直す前に失敗、3 は止めすぎない確かめ）。npm test 1,159 件すべて通った。ADR・開発計画書・印を ADR-024 に。わざと壊す確認に 3 通り。まだ確かめないもの：const へのポインタの指す先、const の string・vector・クラスのオブジェクトの書き換え、`const int *` を `int *` に入れること（次に直す候補）。1 回目の coverage:check は、画面のテスト 1 件（`tests/ui-deep-recursion.test.js` の HAR-033）が 3 つ同時に流した負荷で時間切れになって落ちた（前にも同じことがあった）。流し直すと、エラーの文面を作る行 3 行にテストがなかったので、`tests/cpp-compile-errors/const_field_array_element.cpp`（`b.sizes[1]` → g++ は `b.Box::sizes[1]`）と `tests/compile-errors/const_array_call_index.c`（`a[first()]`）を足した（gcc・g++ と一致）。わざと壊す確認は 116 通りすべて検出。ゲート：coverage:check（行 99.7%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 116 通りすべて検出。この公開の結果を書いた引継ぎはまだコミットしていない（文書だけのコミットは次の作業と一緒に出す。HAR-028）。**次**：const へのポインタの指す先（`*p = 2`・`p->x`）・const の string・vector・クラスのオブジェクト・`const int *` → `int *` を直す候補として利用者に相談する
- **static のメンバー（利用者が選んだ、2026-12-05。ADR-023）＝ 済み・push 済み（`669e5ce`）・公開済み（push の CI 47485009572・公開の手動の実行 47485012430 とも成功）**：`static int count;` ＋ `int Counter::count = 0;`（名前 `Counter::count` の大域の変数。メモリのビューの global に出る）、const の整数・constexpr・inline はクラスの中で値を決める、`Counter::count`・メンバー関数の中の `count`・`a.count`・`p->count`、static のメンバー関数（`this` なし。`Counter::total()`・`a.total()`。クラスの外の定義は宣言の static を引き継ぐ）。エラー 9 つを g++ と同じ文面（`tests/cpp-compile-errors/static_*.cpp`）、定義がなければリンクのエラーの文面。数の型でないもの・クラステンプレートのもの・変数でない式から使うことは「まだ対応していません」。テスト：`tests/cpp-cases/36_static_members.cpp`（g++ の出力・gdb の状態と一致）、ADR-023 例 1〜4（直す前に 4 つとも失敗を確かめた）、`tests/cpp.test.js` に止める 3 例。マニュアル・README・開発計画書・印を ADR-023 に。わざと壊す確認に 3 通り。ゲート：coverage:check（行 99.7%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 113 通りすべて検出。**見つけたこと**：C・C++ とも const をまったく確かめていない（const の変数・引数・const へのポインタ・配列・構造体・const の参照・const のメンバー関数への代入が、gcc・g++ はエラーなのに動く）。型に const の印がないので大きめの作業。利用者は「const の変数への代入から」を選んだ（const へのポインタは次）。**次**：const（下の ADR-024）
- **メンバーの初期値と { } の初期化（利用者の依頼「続けてください」、2026-12-05。ADR-022）＝ 済み・push 済み（`950907a`）・公開済み（push の CI 47475628840・公開の手動の実行 47475636018 とも成功）**：配列のフィールドの初期値 `int nums[3] = {1, 2, 3};`（残りは 0。多すぎれば g++ と同じ `too many initializers for 'int [2]'`）、`Tag tag = Tag("t");`（直接作る）、コンパイラが作るコンストラクタ・集成体の初期化の中のフィールドの初期値の評価をステップにしない、`=` のない `{ }`（`int a[3]{4, 5, 6};`・大域・`int a[]{…}`。`@lezer/cpp` が関数の定義と読むのを `parse.js` の `arrayBraceDecl` で読み直す）、中に `{ }` のある `{ }`（`S u{{5, 6}, 7};`・`vector<vector<int>> v{{1, 2}, {3}};`・`map` も）。コンストラクタの引数の `{ }`（`C c{{2, 3}};`）・クラスの配列／文字列／2 次元の配列のフィールドの初期値は「まだ対応していません」。テスト：`tests/cpp-cases/35_member_init.cpp`（g++ の出力・gdb の状態と一致）、`tests/cpp-compile-errors/member_array_too_many.cpp`、ADR-022 例 1〜4（直す前に 4 つとも失敗を確かめた）、`tests/cpp.test.js` に止める 5 例。マニュアル（使える範囲・まだ使えないもの）・開発計画書・印を ADR-022 に。わざと壊す確認に 3 通り。1 回目の coverage:check で `parse.js` の `inArrayBraceInit` の「関数の外の誤り」の行にテストがなかったので、`tests/cpp-compile-errors/global_missing_paren.cpp`（大域の `int limit = (3;`。g++ と同じ文面）を足した（coverage:check の流し直しが要る）。1 回目のわざと壊す確認は 110 通りすべて検出（途中でテストを足したので印は書かれず）。test:dom は通った（60 本・4,260 件すべて同じ）。ゲート：coverage:check（行 99.6%）・わざと壊す確認 110 通りすべて検出。基底クラスを既定のコンストラクタで作るときのフレームの順（ADR-020 の影響）は、記録のステップの順だけの違いで、合わせるには新しい種類のステップが要り画面に響くので、知られた違いとして残す。**次**：static のメンバー（利用者が選んだ、2026-12-05）
- **クラスの配列（利用者の依頼「続けてください」、2026-12-05。ADR-021）＝ 済み・push 済み（`5bbc0a2`）・公開済み（push の CI 47473356012・公開の手動の実行 47473357649 とも成功）**：`C a[2];`（ローカル・グローバル・2 次元）・`C b[3] = {C(1), 2};`・`{5, 6}`・フィールドの配列 `C items[2];` で、要素ごとにコンストラクタ（宣言は `array:行:列` の印で gdb の 1 回にまとめる、フィールドは implicit）・後ろからデストラクタ。引数のないコンストラクタがなければ g++ と同じエラー（`tests/cpp-compile-errors/class_array_*.cpp` の 2 つ）。`types.js` でフィールドに `loc`。テスト：`tests/cpp-cases/34_class_arrays.cpp`（g++・gdb と一致、直す前は止まった）、ADR-021 例 1〜4（直す前に 4 つとも失敗）。マニュアル・ADR の印を ADR-021 に。わざと壊す確認に 3 通り。1 回目の確認で、使わないクラスの配列に「使われていない」の注意を出していた（g++ は出さない）ので `notices.js` を直した。画面のテスト 1 件（ADR-008 例 1）が同時に流した負荷で一度時間切れ（流し直しで通った）。ゲート：coverage:check（行 99.6%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 107 通りすべて検出
- **写すコンストラクタ（利用者の依頼「進めてください」、2026-12-05。ADR-020）＝ 済み・push 済み（`4c2a4db`）・公開済み（push の CI 47470907294・公開の手動の実行 47470911218 とも成功。公開版のマニュアルに写すコンストラクタを確かめた）**：書いた `C(const C &o)` を、変数の初期化（`C b = a;`・`C b(a)`・`{a}`・配列の { }）・値の引数（関数・メンバー関数・演算子）・値の return で呼ぶ。写すコンストラクタのないクラスは、基底クラス・フィールドのものを順に（implicit の印）。vector・map の要素・範囲 for の値・値のキャプチャ・throw・値の catch は「まだ対応していません」。`Holder h3(h1);`（コンストラクタのない構造体の ( ) の写し）も直した。テスト：`tests/cpp-cases/32_copy_constructor.cpp`・`33_copy_basics.cpp`（g++・gdb と一致。直す前は 33 が 35 か所違い、32 は止まった）、ADR-020 例 1〜4（直す前に 4 つとも失敗）、`tests/cpp.test.js` に止める 5 例。マニュアル・ADR の印を ADR-020 に。わざと壊す確認に 3 通り。**見つけたこと**：クラスの配列 `C a[2];` でコンストラクタ・デストラクタが呼ばれない（出力が違う）、基底クラスを既定のコンストラクタで作るときのフレームの順（ADR-020 の影響）。1 回目の確認で `33_copy_basics.cpp` が g++ の警告（使わない変数）と合わず落ちたので、変数を出力に使うよう直した（g++・gdb と一致を確かめた）。test:dom は通った（60 本・4,260 件すべて同じ）。coverage:check で、前から通っていた行（大域の変数のキャプチャのエラー）にテストがなかったので `tests/cpp.test.js` に足した。ゲート：coverage:check（行 99.6%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 104 通りすべて検出。**次**：クラスの配列のコンストラクタ・デストラクタ（作業中。下の項目）
- **return で移す（ムーブ）（利用者の依頼「本物どおり移す」、2026-12-05。ADR-019）＝ 済み・push 済み（`4638fb9`）・公開済み（push の CI 47468074536・公開の手動の実行 47468078011 とも成功。公開版のマニュアルに return b; の説明を確かめた）**：値の引数・別々のローカル変数を `return 名前;` で返すと中身を移す（string・vector・map は空、クラスは暗黙のムーブがあればフィールドごと）。すべての return が同じローカル変数なら NRVO（前は別々のローカルも NRVO にしてデストラクタを呼ばず、出力が違った）。`check.js` の `returnMoves`、`interpreter.js` の `moveFrom`・`implicitMove`、`parse.js` で引数の `const`。テスト：`tests/cpp-cases/31_move_on_return.cpp`（直す前は gdb と 53 か所違った → 0）、ADR-019 例 1〜4。マニュアルの「関数」の行・ADR の印を ADR-019 に。わざと壊す確認に 3 通り。**見つけたこと**：書いた写すコンストラクタ（`C(const C &o)`）が呼ばれない（`C b = a;`・値の引数・return。出力が g++ と違う。ADR-019 の影響。次に直す候補）。ゲート：coverage:check（行 99.6%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 101 通りすべて検出。**次**：この結果を書いた引継ぎは未コミット（次の作業のコミットと一緒に出す。HAR-028）。次は写すコンストラクタ（田中さんに勧めた。返事待ち）
- **見つけた制限を直す（利用者の依頼、2026-12-05。ADR-018 の追記）＝ 済み・push 済み（`00b479a`）・公開済み（push の CI 47465539378・公開の手動の実行 47465543721 とも成功。公開版のマニュアルに string(3, 'x') を確かめた）**：`string("ab")`・`string()`・`string(3, 'x')`（宣言・式・初期化リスト）と `P p = P{2, 1.5};` を使えるようにした（`parse.js` の `stringConstruct`、`check.js` の ConstructExpression・`classVar`、`interpreter.js` の `construct`）。`string("abc", 2)` などは「まだ対応していません」。テスト：`tests/cpp-cases/30_string_construct.cpp`（g++・gdb と比べて通った）、ADR-018 例 5〜7（直す前に失敗を確かめた）。マニュアルの string の行に作り方。わざと壊す確認に 2 通り。ゲート：coverage:check（行 99.6%）・test:dom（60 本・4,260 件すべて同じ）・わざと壊す確認 98 通りすべて検出。**次**：この結果を書いた引継ぎは未コミット（次の作業のコミットと一緒に出す。HAR-028）。残る違い：g++ のムーブ（値の引数を `return b;` で移す）をエンジンは写す（ADR-018 の影響。大きいので未着手）
- **台帳 XR-025（利用者の依頼、2026-12-05）＝ テンプレート（ADR-018）は済み・push 済み（`00bd406`）・公開済み（push の CI 47463471351・公開の手動の実行 47463498206 とも成功。公開版のマニュアルに 34 種類のサンプルを確かめた）**（範囲は田中さんが「関数＋クラス」を選んだ）：関数テンプレート（推論・`maxOf<double>(…)`）とクラステンプレート（メンバー関数はクラスの中）。見せ方は Go の ADR-007 の案 A（`maxOf<int>`・`Stack<int>::push`・変数は実際の型）。`parse.js`（`templateDecl`・`functionTemplate`・`instantiateClass`・`withTypes`）・`check.js`（`templateCall`・`deduce`）・`types.js`（`tparam`・`tinst`）。テスト：`tests/cpp-cases/29_templates.cpp`（g++・gdb と比較）、`tests/cpp-compile-errors/` に 7 つ、`tests/cpp.test.js` に「まだ対応していません」7 例、ADR-018 例 1〜4（直す前に失敗を確かめた）。サンプル `43_templates.cpp`。gdb の道具 `trace_states.py` を直した（実体ごとの行の番地・`string` の名前）。README・マニュアル・開発計画書・CLAUDE.md を ADR-018 に追いつかせた。わざと壊す確認に 3 通り足した。test:dom は通った（59 本・4,189 件すべて同じ、新しいサンプル 43_templates は比べる相手なし）。マニュアルの日英の順・サンプルの数（34）を直した。わざと壊す確認は 96 通りすべて検出。coverage:check で通っていない 13 行に、テスト（`29_templates.cpp` に `sizeof(Stack<int>)`・`Stack<int>()`・`Stack<double>{}`、宣言だけの「まだ対応していません」）を足した。ゲート：coverage:check（行 99.6%）・test:dom・わざと壊す確認すべて通った。**次**：この結果を書いた引継ぎは未コミット（次の作業のコミットと一緒に出す。HAR-028）。台帳のまだの項目（XR-001・009 は学期後）から次を選ぶ、台帳 XR-025 は done にし CppVisualizer の側を書いた（agentic-coding-notes の `bd0134c`、push 済み）、push・公開は確認を取る。見つけたこと：g++ は値の引数を `return b;` で移す（ムーブ）がエンジンは写す（前からの違い。ADR-018 の影響）
- **台帳 XR-023（利用者の依頼、2026-12-05）＝ HAR-035 は済み・push 済み**（`258bae1`、CI 47457361540 成功。agentic-coding-notes の `0cd70b5` も push 済み）（GoVisualizer の HAR-010 を正に戻した）：`protect-production.py` が引用符の中の `>`・`;`・`|` をリダイレクト・区切りと読まない（`mask_quotes`・`split_segments`）。`tests/harness.test.js` に通す 5 例・止める 2 例（通す例は直す前の hook で失敗を確かめた）。わざと壊す確認に 2 通り・heredoc の壊す場所を直した。台帳 XR-023 に CppVisualizer の側を書いた（Java・Python が残るので「まだ」）。ゲート：全テスト 1,071 件・わざと壊す確認 93 通りすべて検出（画面・エンジンは変えていない）
- **台帳 XR-022（利用者の依頼、2026-12-05）＝ HAR-034 は済み・push 済み**（`ff4d2db`、CI 47455941274 成功。agentic-coding-notes の `7236de2` も push 済み）（GoVisualizer の HAR-009・HAR-003 を正に戻した）：`command-guard.py` が while・until の条件の `pgrep -f`（`[ ]` 入りは通す）と、`pgrep -f` の結果をそのまま kill に渡す形を止める。Monitor にも効く（matcher `Bash|Monitor`）。`mutation-check.mjs` は作業ツリー 4 つで並べ（`CPPV_MUTATION_JOBS`）、止めたら片付ける。壊し方 3 通りを足し 91 通りすべて検出（並べないと 463 秒 → 167〜200 秒）。途中で止めても作業ツリーは残らない。3 つの確認の同時：順に 417 秒 → 同時に 267 秒（2 回とも通った。空きメモリの最小 1.4〜1.7 GB）を CLAUDE.md の「ルーチン」に書いた。台帳 XR-022 に CppVisualizer の側を書いた（agentic-coding-notes に名指しでコミット、未 push。Java・Python の写しが残るので「まだ」）。画面・エンジンは変えていないので `test:dom` の違いは見ていない（測る中で流して違いなし）
- **台帳 XR-030（利用者の依頼、2026-12-05）の CppVisualizer の側は済み・push・公開済み**（`657e585`。CI 47447479289・公開の手動の実行 47447834013 とも成功。agentic-coding-notes の `5d205ac` も push 済み）：駆動役を共通コアの `drive` に置き換えて `trampoline.js` を消し、`write-tracking.js` は C の足し分（`CachingSeen`・書き込みの通し番号・`recorded`）だけをコアの `TrackingRecorder`・`TrackedMap` の派生クラスとして残した（GoVisualizer の write-tracking-core-plan.md の 7 節）。呼び出しの深さの上限を 3,000 段に（`sum(2998)` が動く。ADR-016 例 4、前の上限で失敗を確かめた）。CI の参照を `multilang-core-2026.12.04`・`multilang-2026.12.05` に、CLAUDE.md の「最新」も上げた。ADR-016・017・HAR-033 に追記、マニュアル 4 つの「1,000」を「3,000」に。`scripts/lib/site-dom-compare.mjs` に GoVisualizer のサイトの名前の引数を写し戻した
  - 確かめたこと：移す前と後の 111 本のトレースが同一性の形まで同じ（`compare-traces.mjs`）。画面を `multilang-2026.12.01.4` → `2026.12.05` に上げても C 版・C++ 版の 59 本・4,189 件が同じ（HEAD＋古い画面 と 作業中＋新しい画面を `site-dom-compare.mjs` で比べた）。全テスト 1070 件・`coverage:check`・`test:dom`（違いなし）・わざと壊す確認（mutation、88 通りすべて検出。駆動役の 1 通りは共通コアのテストへ移したので外し、上限の 1 通りは「上限をなくす」に替えた）・`ui-deep-recursion` が 3,000 段で通る
  - 台帳 XR-030 に CppVisualizer の側の済みを書いた（agentic-coding-notes に名指しでコミット、未 push。Python・Java が残るので「まだ」のまま）
  - 公開したサイトで確かめた：止まらない再帰は C 版（日本語）・C++ 版（英語）とも 0.5 秒で 3,000 段の上限の説明を出し、最後まで進めて全タブを開いてもブラウザのエラー 0 件。**ただし `sum(2998)` は、深さより先に画面の最大ステップ数 50,000（画面の作業ブランチの `debugger-adapter.js`。全言語共通）に当たって止まる**（エラー 0 件。この形の再帰で画面が最後まで動くのは約 1,920 段まで）。ADR-016 の追記の例をこれに合わせて直した（未コミット。HAR-028 のとおり次の作業と一緒に出す）
  - **利用者の判断（2026-12-05）：画面の最大ステップ数は 50,000 のまま**（ADR-016 の追記に記録。未コミット）
- Phase 10（型変換の演算子）・HAR-024（画面の回帰テストのキャッシュ）・HAR-025（台帳 XR-011：`?code=` のサンプルを読み終えるまで待つ）は push・公開済み
- 台帳 XR-010（ポートのぶつかり）：3 つのリポジトリとも済み。このセッションで、画面の回帰テストを 2 つ同時に流して両方通ることを確かめ、台帳に書いた（push 済み）
- **台帳 XR-012（利用者の依頼）＝ HAR-026 は済み・push 済み**：運用中のリポジトリを守る hook が、兄弟のタグの一覧（`git -C ../JSInterpreter tag -l`）と heredoc の中身を止めていた。PyVisualizer の直しを写した。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、73 通り）は通した（画面は変えていないので `test:dom` は要らない）。台帳の XR-012 は、JavaVisualizer の側がまだなので「まだ」のまま（agentic-coding-notes も push 済み）
- JavaVisualizer・PyVisualizer のセッションが同時に作業中のことがある。向こうのリポジトリは書き換えない。agentic-coding-notes は共有なので、push の前に `git pull`
- **HAR-027（利用者の依頼）は済み・push 済み**（CI 成功）：セッションの始まりに、この「0. 最新」の節を見せる SessionStart の hook `handoff-show.py`（JavaVisualizer の HAR-007 を写した）。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、74 通り）は通した
- **台帳 XR-007・XR-006（利用者の依頼）は済み・push・公開済み**（このリポジトリ・画面の作業ブランチ `../JSVisualizer-multilang`（`d407297`・`e03a5c2`）・タグ `multilang-2026.12.01`・agentic-coding-notes。公開したサイトで、`19_linked_list` の HEAP が `#0 value:1` から順に並ぶこと、`11_sort_structs` の配列のマスが 194px なこと、エラー 0 件を確かめた）
  - XR-007：配列タブの構造体のマスを、描く文字の幅に（450px → 190px ほど）。XR-006：HEAP の箱の番号を確保した順に（C の言語プロファイルの `heapOrder`）
  - ゲート：`check-siblings --all`（JS・Python・Java は変わらない）、全テスト・`coverage:check`・`test:dom`（12 本で HEAP の箱の番号だけが変わった。意図した違い）・わざと壊す確認（74 通り）。マニュアルのメモリの画像 4 枚を撮り直した
  - CI の `VISUALIZER_REF` と CLAUDE.md の「最新」を `multilang-2026.12.01` に上げた（タグも push 済み。CI は成功）
- **式評価のビューの表が切れる件（利用者の依頼）は済み**：原因は画面の CSS（`.xev-section` が flex で縮み、下の行が切れる。全言語）。画面の作業ブランチで直した（`ed69f43`、ADR-058、タグ `multilang-2026.12.01.2`）。このリポジトリに `tests/ui-exprtrace.test.js`、CI の参照と CLAUDE.md の「最新」を上げ、マニュアルの式評価の画像 4 枚を撮り直した。ゲート（`check-siblings --all`・全テスト・`coverage:check`・わざと壊す確認）は通した。push・公開済み（公開したサイトで、表が 4 つの場面でも切れず、入れ物がスクロールすることを測って確かめた）。JS 版の main の同じ不具合は学期後のマージ（XR-001）まで残る
- **台帳 XR-008（利用者の依頼）は済み**：メモリのビューで、派生クラスの箱を、クラスの名前を添えた点線の枠で分ける（画面の作業ブランチ `036ca7a`・ADR-056 の追記・タグ `multilang-2026.12.01.3`、このリポジトリの `fieldGroups`・ADR-011 の追記・C++ のマニュアル）。ゲート：`check-siblings --all`・全テスト・`coverage:check`・`test:dom`（`cpp:41_inheritance` の 3 場面で枠が出る：意図した違い）・わざと壊す確認（74 通り）。push・公開済み（公開したサイトの `41_inheritance` で、`Cat c` とヒープの `new Cat` が `Animal`・`Cat` の枠に分かれ、`Animal a` は枠なし、エラー 0 件）
- **HAR-028（利用者の依頼）は済み・push 済み**（CI 成功。文書だけの push で CI が走らないことも確かめた）：文書だけ（`docs/`・直下の `*.md`）の push では CI を走らせない（`ci.yml` の `paths-ignore`）。公開の結果を書くだけのコミットは、すぐに push せず次の作業と一緒に出す（CLAUDE.md）
- **HAR-028 の追記（push 済み。CI 成功）**：XR-003 の公開のとき、push の実行が公開の手動の実行を取り消した（push のイベントが 2 秒遅れて届いた）。`ci.yml` の取り消しのまとまりをイベントの種類で分けた。公開はやり直して成功した
- **台帳 XR-003（利用者の依頼）は済み・push・公開**：文字列リテラルを、右の欄の HEAP の下の Static の小見出しの下に描く（画面 `ea5fabb`・ADR-056 の追記・タグ `multilang-2026.12.01.4`、このリポジトリの `heapSection`・ADR-005 の追記・マニュアル 4 つ）。ゲート：`check-siblings --all`・全テスト・`coverage:check`・`test:dom`（C 版の 2 本で Static の区分が出る：意図した違い）・わざと壊す確認（75 通り）
- **台帳 XR-013（利用者の依頼）＝ HAR-029 は済み・push 済み（CI 成功）**：共有の agentic-coding-notes で `git add -A` をして、別のセッションの確認待ちの変更まで自分のコミットに入れた件。`command-guard.py` が、このリポジトリの外（agentic-coding-notes・作業ブランチの worktree）での `git add -A`・`.`・`-u`・ディレクトリ・`git commit -a` を止める（名指しの `git add` は通す）。CLAUDE.md に 1 行。ゲート：全テスト・`coverage:check`・わざと壊す確認（mutation、77 通り）（画面は変えていないので `test:dom` は要らない）。台帳は JavaVisualizer・PyVisualizer の写しが残るので「まだ」のまま（台帳に CppVisualizer の側の済みを書いた）
- **GoVisualizer の段階 S（利用者の依頼。`../GoVisualizer/docs/start-plan.md`）は済み**：`../GoVisualizer` を作り、Go 1.27.4・Delve 1.27.2 を `~/.local/go`・`~/go/bin` に入れて `~/.local/bin` にリンクし、このリポジトリのハーネス（hooks 6 つ・印・わざと壊す確認・文書のテスト・`doctor`・CI）を写した（向こうの `docs/development-plan.md` 5 節）。GitHub に private で作って push し（利用者の許可）、CI は成功。初回のわざと壊す確認の見逃しから、向こうの HAR-001 と台帳 XR-014。agentic-coding-notes は地図・XR-014 を push 済み
- 上の文書だけのコミット（`8fe65f5` など）も、XR-014 のコミットと一緒に push 済み。この引継ぎの push の結果の書き足しは未コミット（Cpp-HAR-028 のとおり次の作業と一緒に出す）
- **台帳 XR-014（利用者の依頼）＝ HAR-030 は済み**：`tests/docs.test.js` が台帳を git の本体の作業ツリーの隣で探す（わざと壊す確認の一時的な作業ツリーで、台帳を使うテストが飛ばされていた）。壊し方「台帳にない番号を引継ぎに書く」を足し、直す前に見逃すことを確かめた。ゲート：全テスト（1052 件）・`coverage:check`・わざと壊す確認（78 通り）（画面は変えていないので `test:dom` は要らない）。GoVisualizer も印を Cpp-HAR-030 に上げ、同じ壊し方を足した（26 通り）。台帳は Java・Py の側が残るので「まだ」のまま。push 済み（CppVisualizer・GoVisualizer とも CI 成功。agentic-coding-notes は別のセッションで push 済み）
- **台帳 XR-016（利用者の依頼）の CppVisualizer の側は済み・未 push**：共通コアの写しの共有（JSInterpreter の ADR-018、タグ `multilang-core-2026.12.01`、push 済み）に合わせ、CI の `INTERP_CORE_REF` と CLAUDE.md の「最新」を上げた（push 済み・CI 成功。agentic-coding-notes も push 済み）。確かめたこと：作業中のソースで一時的に `Recorder.shareSnapshots = false` にして `test:dom` を流し、共有あり（HEAD）・なしで C 版・C++ 版の 59 本・4,189 場面の表示がすべて同じ（台帳の見込みどおり、C/C++ では「変わった」の強調の変化は 0。一時的な行は戻した）。深さ 100 の再帰でトレースのメモリが 21.9 MB → 1.5 MB。全テスト（1052 件）は通した（src は変えていないので `coverage:check`・`test:dom` の印は要らない）。台帳には CppVisualizer の側の済みを書いた（Python・Java の側が残るので「まだ」のまま）
- **再帰の深さ（利用者の依頼）**：案 1（止まらない再帰と決めつけない説明。ADR-004 の追記）はコミット `3553e79`（push）。**続けて台帳 XR-018（利用者「GoVisualizer と同じ方法で」）＝ ADR-016 は済み・コミットして push（利用者の依頼）**：評価器をジェネレーター＋トランポリンにした（`trampoline.js`（2026-12-05 に共通コアへ移して消した）・`interpreter.js` の 49 関数を `function*`、`CRecorder` は `enter`・`exit`・`muted`、`std::sort` の比べ方の関数は入れ子の駆動役）。呼び出しの深さの上限 2000 → 1000（記録の時間が深さの 2 乗。台帳 XR-019）。`sum(500)` が動く（ブラウザでも確かめた）。足したもの：`scripts/compare-traces.mjs`（前後のトレースの比較。111 本すべて同一性の形まで同じ）・`tests/trampoline.test.js`（`yield` の付け忘れをソースで見つける）・ADR-016 例 1〜3（直す前に失敗を確かめた）・わざと壊す確認 3 通り。マニュアル 4 つの「2,000 段」を直し、反映済みの印を ADR-016 に。ゲート：全テスト・`coverage:check`・`test:dom`（違いなし）は通した。わざと壊す確認（mutation、全体）で、書き換えで古くなった壊す場所 3 つを見つけて直し、**HAR-031**（壊す場所がソースにあるかを `tests/harness.test.js` が数秒で確かめる。`mutation-check.mjs` は表を export）。全体を流し直して 81 通りすべてを見つけた。全テストは 1061 件。HAR-031 を Java・Py・Go の写しに要るかは未検討。気づいたこと：長い連結リスト（5,000 個）の記録がとても遅い（前から。XR-019）。台帳は XR-018 に CppVisualizer の側の済みを書いてコミット（`d8c97b1`、push）。agentic-coding-notes には PyVisualizer のセッションの未コミットの変更（README・XR-018・XR-019）があるので、名指しで自分の分だけコミットした

## 0'. 引継ぎの「今の状態」から移した項目（2026-12-13。80 行に収めるため。どれも済み）

- **HAR-032（2026-12-02）**：ADR-016 を push したあと、agentic-coding-notes を `git log … && git push` の 1 つのコマンドで push し、GoVisualizer のセッションのまだ push していなかったコミット `ee30508`（XR-019 の書き足し）まで push した（自分の `d8c97b1` は別のセッションが push 済みだった）。利用者に伝えた。`command-guard.py` が共有のリポジトリの push をほかのコマンドとつなぐと止め、push だけなら出ていくコミットを見せて確かめる。テスト・わざと壊す確認 1 通り（全体 82 通りすべてを見つけた）・CLAUDE.md に 1 文。コミット `b7d15b4`・push 済み（CI 成功）
- **ADR-016・HAR-032 は公開済み**（2026-12-02、利用者の依頼。手動の実行 46777540400 成功）。公開したサイトで確かめた：C 版 `sum(500)` が 3.1 秒で最後まで動き正しい出力・`sum(1000)` は 6.5 秒で上限の説明（日本語）・C++ 版（英語表示）`sum(500)` も動く。ブラウザのエラーは 0 件。この書き足しは未コミット（HAR-028 のとおり次の作業と一緒に出す）
- **台帳 XR-019（利用者の依頼）＝ ADR-017 は済み**：記録の写しを、書き込みを数えて使い回す（GoVisualizer の `write-tracking.js` を写し、C で 3 つ足した：`static` のスコープ・書き込みのない物の写しの使い回し `CachingSeen`・写していない箱への書き込み）。sum(998) 3.7 秒 → 0.1〜0.3 秒、止まらない再帰 0.3 秒・11 MB、連結リスト 1,000 個 110 秒 → 11.5 秒。`tests/write-tracking.test.js`（追跡あり・なしの比較 111 本＋22 の形）・ADR-017 例 1（直す前に失敗を確かめた）・わざと壊す確認 6 通り。途中で直したこと：ラムダ式のノードへの書き足しの知らせ忘れ・`TrackedMap` のフィールドで JSON が循環。`test:dom` は違いなし。マニュアル 4 つの「1,000 段で数秒」を消し、反映済みの印を ADR-017 に。台帳 XR-019 に CppVisualizer の側を書いてコミット（`77d8f24`）。**この push は PyVisualizer のセッションが行う**（利用者。こちらからは agentic-coding-notes を push しない）。呼び出しの深さの上限を 3,000 段に上げて公開（`21df436`、手動の実行 46801387746）したところ、止まらない再帰のあと画面の呼び出しツリー（JSVisualizer の `trace-builder.js` の `#computeCost`）が JS のスタックを使い切った。**利用者の判断で 1,000 段に戻して公開し直した**（`64a7a14`、push・公開済み、CI・手動の実行 46807812646 とも成功。ゲート：全テスト 1069 件・coverage:check・test:dom 違いなし・わざと壊す確認 89 通り）。公開したサイトで確かめた：止まらない再帰が C 版・C++ 版とも 0.4 秒で上限の説明を出し、最後まで進めて全タブを開いてもブラウザのエラー 0 件。`sum(998)` は 0.3 秒で正しい出力。この書き足しは未コミット（HAR-028）。**利用者の判断（2026-12-02）：上限は 1,000 段のまま。XR-021（画面の再帰）は、別途、共通モジュール化のときにその作りで直す**（台帳 XR-021 に記録：コミット `fa0f27b`、push は PyVisualizer のセッション）。HAR-033（`tests/ui-deep-recursion.test.js`：上限の深さで画面を最後まで進め全タブでエラーなし）、台帳 XR-021（画面を直したら 3,000 段に上げる。GoVisualizer にも同じ不具合がありそう。agentic-coding-notes にコミット済み・push は PyVisualizer のセッション）。ゲート：全テスト 1068 件・`coverage:check`・`test:dom`（違いなし）・わざと壊す確認 88 通り。コミット・push・公開（利用者の依頼）

## 0'. Phase 8 を終えたとき（2026-11-30）

**Phase 8（参照を返す関数）は済み**（[phase8-report.md](phase8-report.md)、ADR-013）。呼び出しの結果が参照なら `e.refReturn`（check.js の `callResult`）。実行は、値が要る所で `refValue`、場所が要る所で `addrOf` が返した参照の場所を使う。比べる道具は、同じ行から次の関数を呼ぶとき、戻った所で記録しない（`callsAgainOnLine`）。マニュアルの日本語版・英語版のコードの並びをテストが比べる（HAR-019）。push・公開は利用者の確認を取ってから。

### そのときの状態（その後 push・公開した）

- main のコミット `10c8f19`（Phase 8）は **まだ push していない・公開していない**（引継ぎを書いたコミットと合わせて、`git status -sb` で `ahead 2`）。それより前（Phase 7・紛らわしい構文エラーの直しまで）は push・公開済み
- コミットの前のゲートはすべて通した：全テスト 996 件、`npm run coverage:check`（抜けは理由を登録した 30 行だけ）、`npm run test:dom`（59 本・4189 件すべて同じ）、`npm run mutation:check`（61 通りすべて見つけた）
- 作業ツリーはきれい。台帳（`../agentic-coding-notes`）にも push していない変更はない（Phase 7 のときに push 済み）
- 公開中の C++ 版の日本語マニュアルには、「まだ使えないもの」に「演算子の多重定義」が残っている（HAR-019。`10c8f19` で直した。公開すると直る）

### 次のセッションの最初にやること（Phase 8 のあと。1・2 の前半は済み）

1. **push・公開の確認**：利用者に「Phase 8（`10c8f19`）を push・公開してよいか」を聞く。許可が出たら、`git push origin main` → `gh workflow run ci.yml`（手動の実行だけが GitHub Pages に公開する）→ `gh run watch` でテスト・公開の両方の成功を確かめる → 公開したサイト（https://tntetsu.github.io/CppVisualizer/ ）で参照を返す関数を使うプログラム（`tests/cpp-cases/25_ref_return.cpp` の中身など）を最後まで実行し、ブラウザのエラー 0 件と、日本語マニュアルの直りを確かめる → phase8-report に「追記：公開」を書いてコミット（phase7-report の追記と同じ形）
2. 残った課題（phase8-report 4 節）：式評価のビューで `first(v) += 5` の呼び出しの結果の行が出ない／`operator()`（関数オブジェクト。gdb の道具はいまラムダ式と見なしている）・型変換の演算子
3. 台帳の「まだ」の項目（XR-001・003・006・007・008）。どれも直す先が JSVisualizer の作業ブランチで、その場で決めない（利用者に聞く）

## 0'. Phase 7 を終えたとき（2026-11-30）

**Phase 7 は済み**（[phase7-report.md](phase7-report.md)、ADR-011・ADR-012）。7c（演算子の多重定義）：`operatorCall`（check.js）が、クラスのオブジェクトのある演算子を演算子の関数の呼び出し（`e.opCall`）にする。`ostream &` を返す関数だけは参照を返せる。`operator<` で比べ方の関数を渡さない `sort`。push・公開は利用者の確認を取ってから。

### 次のセッションの最初にやること（Phase 7 のあと）

1. 残った課題（phase7-report 5 節。Phase 7 と紛らわしい構文エラーの直しは 2026-11-30 に push・公開した）：参照を返す関数（`operator+=`・`operator[]`・`operator=`）。メンバーの初期値・空の `{ }`・初期化つきのキャプチャの紛らわしい構文エラーは直した（ADR-011 の追記）
2. 台帳の「まだ」の項目（XR-001・003・006・007・008）

## 0'. Phase 7b を終えたとき（2026-11-30）

7a（継承）・7b（仮想関数）は済み（ADR-011）。

- 7a：`public` の単一継承。フィールドは基底クラスのものを先頭に平らに並べ（各フィールドに宣言したクラス `owner`）、自分のフィールドは g++ と同じ位置（単純でない基底クラスの詰め物の所）から。`protected`、`: Animal(…)`、`Animal::speak()`（`qualifier` の付いた名前）、派生 → 基底の変換
- 7b：クラスごとの仮想関数の表（`st.vtable`）。呼び分けはオブジェクトの実際の型（`__c.dyn`。コンストラクタ・デストラクタの途中はそのクラス）。仮想関数のあるクラスは先頭に 8 バイト。純粋仮想関数・抽象クラス・`override` の確かめ・仮想デストラクタのない `delete` は止める
- gdb の道具：基底クラスのフィールドを平らに並べ、`_vptr` を外す。基底クラスの参照は参照の型のフィールドだけ比べる
- 台帳に一覧を足した（`../agentic-coding-notes/cross-repo/index.mjs`。項目を足したら流す。`tests/docs.test.js` が古さを調べる）。XR-008（基底クラスのフィールドの区別）を足した
- 7c の計画（済み）：`operator+`・`==`・`<`（`sort` の既定の比べ方にも）・`<<`（`cout << obj`）・`+=`・単項の `-`・`[]`。メンバーと非メンバー。gdb の関数名は `Vec::operator+`・`operator<<`（`fname` は ( の前で切るので `operator<<` になる。`operator()` はラムダ式と見なしているので、関数呼び出しの演算子はまだ扱わない）

## 0'. Phase 6 を終えたとき（2026-11-30）

**Phase 6（関数を値として渡す）は済み**（[phase6-report.md](phase6-report.md)、ADR-010 とその追記）。6a・6b とも本物の gcc・g++・gdb と一致。

- 6b：`sort(first, last, 比べ方)`（libstdc++ 13 の `std::sort` を `src/engine/stdsort.js` に写した。`tests/stdsort.test.js` が本物と比べる順を照らし合わせる）、ラムダ式（`[x]`・`[&x]`・`[=]`・`[&]`・`-> 型`。値は `lambda#N`）。サンプル `samples/cpp/40_sort_lambda.cpp`
- gdb の道具：ラムダ式の本体の最初の行にブレークポイント、名前は `lambda` にそろえる、`__closure`・クロージャの変数・`~<lambda>` は比べない
- 6a・6b は 2026-11-30 に push し、公開した（利用者の確認を取って、ワークフローを手動で実行。テスト・公開とも成功。公開したサイトで新しいサンプルの実行とブラウザのエラー 0 件を確かめた）

### 次のセッションの最初にやること（Phase 6 のあと）

1. 残った課題（phase6-report 6 節）：クラスの中のメンバーの初期値（`int v = 1;`）、`mutable`・ジェネリックラムダ、範囲 `for` の構造体の参照の書き方
2. 継承・`virtual`・演算子の多重定義（授業で使う範囲を見てから）
3. 台帳の「まだ」の項目（XR-001・003・006・007）

## 0'. Phase 6a を終えたとき（2026-11-30）

**Phase 6（関数を値として渡す）を始めた**。6a（C）は済み（ADR-010）、次は 6b（C++）。

- 6a：関数へのポインタ（宣言・`typedef`・配列・フィールド・引数・戻り値・`(*f)(…)`）、`qsort`・`bsearch`（glibc 2.39 と同じ順・同じ時期に要素を動かす）、名前のない引数のプロトタイプ（`int f(int *);`）、C++ の多重定義した関数の名前を型で選ぶ。サンプル `samples/c/35_qsort.c`
- 値の形：関数へのポインタの値は `CFnPtr`（呼び出し先の値 `JSFunction` と別。画面が `JSFunction` を変数の列から外すため）
- gdb の道具：値として使われる関数にブレークポイントを置き、ライブラリの中から呼ばれた所で止まって新しい呼び出しとして数える（`trace_states.py`）
- ハーネス：本物と比べるケースに、引数の中で 2 つの関数を呼ぶ式を 2 度書いた → `tests/eval-order.test.js`（HAR-018）。test:dom が C++ 版も比べるようになった
- **6b でやること**：`sort(v.begin(), v.end(), cmp)`（関数の名前）とラムダ式（キャプチャなし・`[=]`・`[&]`・`[x]`・`[&x]`、`auto f = [](int x) { … }`）。libstdc++ 13 の `std::sort`（introsort：`__introsort_loop`・3 つの中央の軸・`__unguarded_partition`・16 個以下の `__insertion_sort`・`__final_insertion_sort`・深さの限度で `__partial_sort`）を写す。比べ方の関数の中で止まったとき、vector の途中の中身（`__unguarded_linear_insert` の「穴」を含む）が本物と同じになるように。gdb ではラムダ式の関数の名前（`main()::{lambda(int, int)#1}::operator()`）を合わせる必要がある

## 0'. Phase 5 を終えたとき（2026-11-30）

**Phase 5（C++）は済み**（[phase5-report.md](phase5-report.md)、ADR-009 とその追記 5a〜5d）。C++ 版のサイトはサイトの直下（`web/`）、C 版は `web/c/`。

- 5d で：C++ のサンプル 30 本（C 版を写した 20 本＋ C++ の機能の 10 本）、マニュアル（`manual/cpp/`。画像は `node scripts/capture-manual-screenshots.mjs cpp`）、README、全サンプル × 全タブのブラウザのエラー 0 件（`node scripts/capture-spike.mjs` が C++ 版も見る）
- 5d で直したこと：継承などを黙って読み飛ばしていた（変換の前に「まだ対応していません」で止める）、C++ 版の空のポインタを `nullptr` と書く、long の配列がいつも「変わった」に見えていた（BigInt を JSON にできるように）。ADR-009 の追記 5d の例 12〜14
- 道具：`npm run test:dom` が C++ 版も比べる（`--only cpp:33_class`）。`node scripts/run.mjs x.cpp` は C++ として動かす。マニュアルのテストは両方のサイトを見る
- **C++ 版は 2026-11-30 に公開した**（利用者の確認を取って、ワークフローを手動で実行。テスト・公開とも成功）：https://tntetsu.github.io/CppVisualizer/ （C 版は …/c/）

### 次のセッションの最初にやること

1. 残った課題（phase5-report 7 節）：継承・`virtual`・演算子の多重定義・テンプレート・ラムダ式・イテレータ、C の `qsort`。授業で使う範囲を見てから
2. 台帳の「まだ」の項目（XR-001・003・006・007）

## 0'. Phase 5a〜5c の途中（2026-11-30）

**Phase 5（C++）を始めた**（ADR-009）。進め方は 5a（土台）・5b（クラス）・5c（`vector`・`map`・例外）・5d（アプリ）。C の `qsort` は後回し（C++ の関数を値として渡す仕組みとまとめる。利用者の了承済み）。

- 5a の前半は済み：言語の切り替え（`lang: 'cpp'`）、`using namespace std;`・`std::`、`cout`/`cin`/`cerr`/`endl`（`src/engine/iostream.js`）、参照（`CRef`）、多重定義（引数の型を含めた鍵）、`new`/`delete`（ASan の文面の組の違い）、`struct` の名前だけで型、`void *` の暗黙の変換はエラー、`'a'` は `char`
- 本物との比較：`tests/cpp-cases/*.cpp`（出力・`g++`）、`tests/cpp-compile-errors/*.cpp`（エラーの行と文面）、`tests/line-state.test.js`（`g++` + `gdb`。C++ の関数名の `(…)` を外して比べる）、`tests/notices.test.js`（`g++ -Wall`）
- C++ 版のサイトは、作っている間は `web/cpp/`（`scripts/build.mjs` の `SITES`）。撮影は `node scripts/shot.mjs <サンプル|x.cpp> --cpp`。サイトの直下は C 版への案内のまま（5d で C++ 版にする）
- 5a の後半も済み：`std::string`（値の型 `CppString`。`s[i]`・メソッド・`+`・比べる・`getline`・`to_string`・`stoi`）、範囲 `for`（`ForOfStatement`・各回の `RangeCheck` と `LoopBinding`）、`auto`
- C++ のサンプル（作っている間）：`samples/cpp/40〜44`。5d で JS 版の 21 本に対応するものをそろえる
- 5b（クラス）も済み（ADR-009 の追記 5b）：メンバー関数（`Counter::add`。`this`）・`public`/`private`・コンストラクタ（初期化リスト・委譲・多重定義・既定値）・デストラクタ（ブロック・関数の終わり・一時的なオブジェクト・`delete`・グローバル・NRVO）。`tests/cpp-cases/11〜13` が g++ の出力と g++ + gdb の変数の状態に一致
- gdb との比較の道具に足したこと（`tests/tools/trace_states.py`・`state-changes.js`）：C++ の関数名の `(…)`・`[abi:cxx11]` を外す、作りかけ（宣言の行の途中で値のない）変数を外す、コンパイラが作った関数（関数の行がクラスの頭の行）に入らない、同じ関数の続けての呼び出しを戻り先で見分ける、`main` の前後は比べない、`new[]`・`delete[]` の要素ごとの呼び出しは 1 回に数える（`frame.site`）、コンパイラが作る関数の中からの呼び出しは比べない（`site: 'implicit'`）
- 5c も済み（ADR-009 の追記 5c）：`vector`（配列タブに出る）・`map`（ヒープの側の箱）・例外（`CppThrow`。抜けるときのデストラクタ、`CatchBinding`、捕まえられなければ terminate）・`sort`/`reverse`/`max`/`min`/`swap`。`tests/cpp-cases/14〜17` が g++ の出力と g++ + gdb の変数の状態に一致
- あわせて：配列・構造体・vector・map を指す参照は箱への矢印（`map` の要素はマスへ）。フレームの型の表を書くたびに新しく（同じ名前・違う型の変数の型が、後の型に変わって見えていた。C にも効く）
- 次にやること：**5d**（C++ のサンプルを JS 版の 21 本に対応させる（C 版のサンプルを C++ の書き方に）＋ C++ 向け（参照・クラス・vector・map・例外）、マニュアル（`manual/cpp/`）、サイトの直下を C++ 版に（`scripts/build.mjs` の SITES の out を `web/`）、公開の確認）

## 0''. Phase 4 のあと（2026-11-30）

- **配列タブで、ポインタの指す配列を見せる**（ADR-008、画面は JSVisualizer の ADR-057、タグ `multilang-2026.11.30.2`）：`int *a = malloc(…)`・引数 `int arr[]` を配列として、`p = a + 2` をマス目の下の印として描く。文字のマスを `'c'` と書く
- **他のリポジトリに回す課題の台帳**（HAR-016）：`../agentic-coding-notes/cross-repo/`。セッションの始まりに hook が、このリポジトリに関係する「まだ」の項目を見せる。報告書・ADR で他のリポジトリに回す課題を書くときは、台帳に載せて番号（`XR-NNN`）で指す（テストが強制）。2026-11-30 時点の「まだ」：XR-001（学期後のマージ）・XR-003（静的な領域の欄）・XR-006（HEAP の箱の番号）・XR-007（構造体の配列のマスの幅）
- hook の修正：heredoc で書いたコミットのメッセージの「test:dom」を読むようにした（HAR-016）

## 0'''. Phase 4 を終えたとき（2026-11-30）

**Phase 4（C のアプリ）は済み**（[phase4-report.md](phase4-report.md)）。次は **Phase 5（C++）**。2026-11-30 にリポジトリを公開し、https://tntetsu.github.io/CppVisualizer/c/ に公開した（公開は `gh workflow run ci.yml` の手動の実行。push では公開しない）。

- マニュアル：`manual/c/manual.html`・`manual.en.html`、画像 21 枚 × 2 言語（`manual/c/ja`・`en`）。撮り直しは `node scripts/capture-manual-screenshots.mjs`（ポート 8163）。ビルドが `web/c/` にコピーし、画面の「?」が開く
- 形のテスト `tests/manual.test.js`（画像・リンク切れ、日英の節と画像の並び、サンプルの数）
- README（日本語・英語）
- 公開の仕組み：`ci.yml` に、手動で実行したとき（workflow_dispatch）だけ `web/` を GitHub Pages に公開するジョブを足した。サイトの直下は、C++ 版ができるまで `c/` へ移る案内のページ（`scripts/build.mjs`）
- 全 25 本 × 全タブでブラウザのエラー 0 件。テスト：`npm test` 509 件
- 画面・共通コアは変えていない（タグは `multilang-2026.11.30` のまま）

### 次のセッションの最初にやること

1. （済み：公開）PyVisualizer の `docs/multilang-plan.md` 4.3 節からこのリポジトリの計画書へのリンクを足す（PyVisualizer の main を変えるので、確認してから）
2. Phase 5（C++）の前に：関数へのポインタ（`qsort`）を入れるかの検討（開発計画書 5 節）
3. Phase 5：開発計画書 1 節の C++ の範囲。サイトは `web/`（直下）。`scripts/build.mjs` の `SITES` に C++ を足すと、直下の案内のページは作られなくなる（`web/app.bundle.js` があるとき）。マニュアルは `manual/cpp/` に
4. 残った課題（phase4-report 6 節）：HEAP の箱の番号が確保した順でない（画面の変更）、`(→[0])[i]` の読みやすさ

---

## 0'''''. Phase 3 を終えたとき（2026-11-30）

**Phase 3（C の言語プロファイル）は済み**（[phase3-report.md](phase3-report.md)、ADR-006）。次のセッションは **Phase 4（C のアプリ）** から。

- 式評価のビュー：配列を渡す所は `&arr[0]`、後置の演算子の左のポインタは `(&arr[0])[2]`。`&m[1][3]`。`static int`。解放し忘れはコンソールの最後の注意の行（画面の言語で）
- 画面（JSVisualizer の作業ブランチ）：解放し忘れた箱を描くため、値の見せ方に `unreachable`・`leaked` を足した（ADR-056 の追記）。タグ `multilang-2026.11.30`（CI の参照も上げた）
- 撮影の道具に `--lang en`
- 2026-11-30 に main を push した（Phase 2・3 のコミット）
- そのあと、利用者の依頼で：注意（`if (x = 1)` など 12 種。ADR-007）、終わった時点の解放し忘れた箱をメモリのビューに描く（ADR-006 の追記）、兄弟の画面の比較を 1 時間から 6 分に（HAR-015）。自分自身を指す構造体の型が JSON にできず、連結リストのポインタがいつも「変わった」になっていた不具合も直した
- JSVisualizer の作業ブランチとタグ `multilang-2026.11.30`、このリポジトリの main を push 済み（CI は成功）
- 画面を変えたら `node scripts/check-siblings.mjs`（JS 版と関係する言語だけ。タグの前は `--all`、約 6 分）
- テスト：`npm test` 501 件。わざと壊す確認 37 通り

### 次のセッションの最初にやること（Phase 4）

1. JavaVisualizer の Phase 4（マニュアル・デプロイ）の報告書と、`.github/workflows/deploy.yml` を読む（handoff 3 節の表）
2. マニュアル（日本語・英語）。サンプルの一覧は `samples/c/samples.json`
3. デプロイの仕組み（`…/CppVisualizer/c/`。push ではテストとビルドだけ、公開は手動）。**公開・リポジトリの公開設定の変更は、利用者に確認してから**
4. Phase 3 の残り：4 節の 3 つのうち、注意と解放し忘れた箱は済み（報告書の追記）。式評価のビューで malloc の領域を指すポインタが `(→[0])[i]` と書かれる読みやすさは、授業で使ってみてから

---

## 0''''. Phase 2 を終えたとき（2026-11-27）

**Phase 2（C のエンジンの MVP）は済み**（[phase2-report.md](phase2-report.md)）。次のセッションは **Phase 3（C の言語プロファイル）** から。

- このセッションの最後に足したもの：`fgets`・`sprintf`・`snprintf`・`atof`・`strchr`・`strrchr`・`strstr`・`isalnum`、`scanf` の幅・`%*d`・`%x`・`%o`（`tests/cases/22_input_library.c`）。まだ対応していないライブラリの関数は「まだ対応していません」（ADR-004 の追記）。配列へのポインタの宣言（`int (*p)[3]`）も「まだ対応していません」
- 関数へのポインタ（`qsort`）は MVP の外のまま（Phase 5 の前に検討）
- テスト：`npm test` 411 件。わざと壊す確認 32 通り

### 次のセッションの最初にやること（Phase 3）

1. [phase2-report.md](phase2-report.md) の 4 節（残った課題）と、[phase1-report.md](phase1-report.md) の 4 節を読む
2. 値の見せ方の課題を決める（ADR）：`static` の変数の印、式評価のビューのポインタの書き方（`&arr[0][1]` の読み違え）、配列の 1 つ先を指すポインタ、止めない警告を「注意」として見せるか。画面（JSVisualizer の作業ブランチ）を変えるなら、JS・Python・Java が変わらないことを `node scripts/check-siblings.mjs` で確かめてからタグ
3. 英語表示（実行時エラーの見出し）と、解放し忘れ（`leaks`）の知らせ方
4. Phase 3 の報告書

---

## 0'''. Phase 2 の途中（2026-11-27）

**Phase 2 を進めている**。このセッションでは、静的な検査の範囲を決め（ADR-004 の末尾の追記「静的な検査の範囲」）、構文エラーを gcc と同じ順・文面で知らせるようにし（ADR-001 の末尾の追記）、`printf` の書式の大量比較と `memset`・`memcpy` を足し（ADR-002 の追記）、サンプルを 25 本にした。

- 止めるもの：gcc 14 でエラーになったもの（暗黙の宣言・型のない宣言・型の違うポインタ・ポインタと整数・`return` の値の有無）と、`-Wall` の警告のうち結果が決まらないもの（`printf`・`scanf` の書式と引数の型の違い・引数の不足、文字列リテラルとの `==`、`void main`）。英語は gcc の警告と同じ文面で、`tests/stricter/`（35 種）が gcc の警告（`-Wall -pedantic`）と行・文面を比べる
- 止めないもの：`if (x = 1)`・使わない変数など、意味の決まっている警告（Phase 3 で「注意」として見せるかを決める）
- まだ対応していない構文は `tests/unsupported/`（可変長の配列・関数の中の `#define`・`#ifdef`・`switch` の前の文）
- 書式の照らし合わせは `src/engine/format-spec.js`。書式が文字列リテラルなら静的な検査、そうでなければ実行時に同じ関数で調べる。これで `printf("%d", 1.5)` が JS のエラー（BigInt）で落ちていた不具合も直った
- ハーネス：わざと壊す確認が `git mv` した移動を写していなかった（HAR-012）。壊し方は 25 通り
- **構文エラー**（ADR-001 の末尾の追記）：lezer が誤りを見つけたら、まず関数の本体の文の形を gcc と同じ順で読む（`src/engine/structure.js`）。`for (…; i++ {`・`if x > 0)`・`case 1` の `:` の忘れ・余分な `}`・`else` の位置・`08` など、よくある誤り 24 例のうち 22 例が gcc と同じ行・文面になった（`tests/compile-errors/` に 37 種を足した）。あわせて、後ろの誤りのせいで関数の先頭の正しい宣言（`int i = 0, x = 1;`）を誤りとしていた不具合を直した。gcc が意味の誤りとして先に知らせる 2 例（`then`・`int b[3] = 1, 2, 3};`）は違うまま
- 正しいプログラムを誤りとしないことは `tests/structure.test.js`（全サンプル・全比較ケース）。わざと壊す確認（28 通り）で、以前の不具合を戻してもテストが見逃すことが分かり、読み方がやめたあとの形のテストを足した
- ハーネス：画面の回帰テストが、あとから描かれる実行トレースの図のせいで偽の違いを出した（HAR-013）。取り込みを `scripts/lib/page-snapshot.mjs` にまとめて直した
- テスト：`npm test` 402 件

- **`printf` の書式の大量比較**（`tests/format.test.js`）：乱数で作った約 3,000 個の書式の指定（フラグ・幅・精度・長さ・`*`、丸めのちょうど真ん中の値を含む）を glibc と比べ、すべて一致。見つけた不具合：`%#g` で数字が 1 桁のとき小数点を落としていた（`1.e-83`）。NaN は `-nan` にした（ADR-002 の追記）
- **`memset`・`memcpy`・`memmove`**（ADR-002 の追記）：範囲のスカラーを並べて扱う。`tests/cases/20_memset_memcpy.c` が gcc の出力・gdb の変数の状態と一致。重なる `memcpy`・範囲の外は未定義動作として止める。スカラーの途中で切れる範囲・型の違う写し方は「まだ対応していません」
- わざと壊す確認は 31 通り（丸めの誤りを最初は見逃したので、ちょうど真ん中の値を生成に足した）

- **サンプルを 25 本に**（JS・Java 版の 01〜14・18〜23 に対応。C の分類に `scanf` の入力の 34 を足した）。目録は Java 版と同じ分類。すべて gcc の出力・gdb の変数の状態と一致、全サンプル × 全タブでブラウザのエラー 0 件
- **不具合**：関数の中の `static` の変数を呼び出しのたびに作り直していた（`1 1 1`）。ブロックごとの残るスコープにし、gdb との比較にも入れた（ADR-002 の追記、`tests/cases/21_static_local.c`）
- ハーネス：撮影の道具が `--help` をサンプルの名前と読み、リポジトリの直下に画像を書いた（HAR-014）。わざと壊す確認は 32 通り

### 次のセッションの最初にやること（Phase 2 の続き）

1. Phase 2 の残り：関数へのポインタ（`qsort`）を入れるかの検討（入れるなら structure.js の宣言の読み方も足す）。そのあと、5 節の MVP の範囲（`development-plan.md`）と照らし合わせ、足りないもの（`do`/`while` などはある。`atof`・`strchr`・`sprintf` など入門でよく使うライブラリ）を洗い出す
2. Phase 2 の報告書（`docs/phase2-report.md`）を書き、開発計画のステータスを「済み」にする
3. Phase 3 に回したもの：`static` の変数の見た目、式評価のビューのポインタの書き方（phase1-report 4 節）、`if (x = 1)` などの「注意」の見せ方

---

## 0''. Phase 1 を終えたとき（2026-11-27）

**Phase 1（土台の調整）は済み**（[phase1-report.md](phase1-report.md)、ADR-005、JSVisualizer の ADR-056）。次のセッションは **Phase 2（C のエンジンの MVP）** から。

- 画面（`../JSVisualizer-multilang`、`feature/multilang`）：言語プロファイルの `valueModel` に省略できる `pointer`・`inFrame`・`embedded`・`stale` を足し、メモリ・オブジェクトのビューで使う。JS・Python・Java は持たないので画面は変わらない（比べた結果は報告書 3 節）
- CppVisualizer：`memory.js` の `pointee()`、`lang/c.js` の新しい見せ方（ポインタは `&a[2]` と書き、矢印は `pointer` で）
- テスト：`npm test` 237 件。`npm run coverage:check` は理由のない行 0

### ハーネス（2026-11-27 に入れた。まず [docs/harness/README.md](harness/README.md) を読む）

- **hooks が効いている**：運用中の `../JSVisualizer`・`../JSInterpreter`・`../BhvVisualizer` は書き換えられない。push は利用者に確かめる。`pkill -f` は使えない
- **コミットの前に印が要る**：`src/`・`tests/` を変えたら `npm run coverage:check`、エンジン・言語プロファイル・サンプルを変えたら `npm run test:dom`、テスト・hook を変えたら `npm run mutation:check`。書き換えとコミットは別のコマンドにする
- 画面（作業ブランチ）にタグを付ける前に `node scripts/check-siblings.mjs`（約 1 時間）
- 失敗したら、指示を足すだけで済ませず、ハーネスを直して `docs/harness/HAR-NNN-*.md` に記録する
- 環境は `npm run doctor` で点検する

### 次のセッションの最初にやること（Phase 2）

1. [phase1-report.md](phase1-report.md) の 4 節（残った課題）と、[phase0-report.md](phase0-report.md) の 8 節（Phase 2 の作業項目）を読む
2. 静的な検査の範囲を決める（gcc の警告のどれを止めるか。`tests/stricter/` の 10 種＋`i = i++` の形。ADR-004 に追記）
3. 構文エラーの説明を、よくある誤りで gcc の文面に合わせて広げる（`for (…; i++ {`・`if x > 0)` など）
4. `printf` の書式の大量比較（JavaVisualizer の `tests/format.test.js` に当たるもの）、`memset`・`memcpy`
5. サンプルと比較のケースを増やす（JS 版の 21 本に対応させる。サンプルは 1 行 1 文で書く。gdb との比較のため）

---

## 0'. Phase 0 を終えたとき（2026-11-26 夜）

**Phase 0（スパイク）は済み。Go**（[phase0-report.md](phase0-report.md)、ADR-001〜004）。次のセッションは **Phase 1** から。

- Phase 0 のコードはコミット済み（abf15b3。push はしていない）。`npm run test:dom` が使える（HEAD と比べる）
- PyVisualizer の `docs/multilang-plan.md` 4.3 節から、このリポジトリの計画書へのリンクを足した（PyVisualizer の main、c4d875c。push はしていない）
- テスト：`npm test` 197 件（gcc・gdb の結果は `tests/.cache/` に残すので 2 回目から数秒）。`npm run coverage:check` は行 99.1%、通っていない 26 行はすべて理由を登録済み
- 画面・共通コアは **変えていない**（タグ `multilang-core-2026.11.25.2`・`multilang-2026.11.26.2` のまま）

### 次のセッションの最初にやること（Phase 1）

1. [phase0-report.md](phase0-report.md) の 3.3 節（画面の問題）と 8 節を読む。スクリーンショットは [docs/phase0/](phase0/)
2. JSVisualizer の作業ブランチ（`../JSVisualizer-multilang`）で、メモリのビュー（`src/views/memory-view/index.js`）を C に合わせて広げる設計を決める（ADR）：
   - ポインタを、指す先（変数・配列の要素・構造体のフィールド）への矢印 1 本で描く（いまは「`int *` の箱」を経由した 2 段の矢印。言語プロファイルの `valueModel` が `kind: 'object'` で箱にしている）
   - スタックの配列・構造体をフレームの中に描く（いまは Heap の側）。ヒープ（malloc）と静的な領域（文字列リテラル・グローバル）を分ける
   - 変数を指すポインタ（`&x`。いまは文字）を矢印にする
   - 解放した領域・終わったスコープの領域の見せ方
   - 値の書き方 `(→: {…})`（式評価・変数のビュー）
   - JS 版・Python 版・Java 版の見え方は変えない（言語プロファイルで切り替える形にする）
3. 足したら、JS 版の画面（PyVisualizer の `scripts/capture-js-dom.mjs`）・Python 版のテスト・Java 版の `npm test` と `npm run test:dom` が変わらないことを確かめ、新しいタグを付けて参照を上げる（CLAUDE.md「作業上の注意」）
4. Phase 1 の報告書 `docs/phase1-report.md`

### Phase 0 で分かったこと（CLAUDE.md の「C で分かったこと」にも書いた）

- `@lezer/cpp` の式の木は C の優先順位と合わない → 式は `ExprParser` で読み直す（ADR-001）
- gcc は関数の引数を右から評価する。エンジンは左から（ADR-003）。比較のテストに順序に頼るプログラムを入れない
- gdb での変数の状態の比較のこつは `tests/tools/trace_states.py` の先頭
- gcc が警告だけで通すがエンジンが止めるもの（`tests/stricter/`）の範囲は Phase 2 で決める（ADR-004）

---

## 以下、リポジトリを作ったときの引継ぎ（2026-11-26。JavaVisualizer のセッションから）

このリポジトリは、JavaVisualizer の作業（Phase 0〜5 と公開、テストのルーチン作り）を終えたセッションで作った。次のセッションは、この文書を読んで Phase 0 から始める。

## 1. いまの状態

- `../CppVisualizer` を作り、`git init`・`npm install` まで済んでいる（`@lezer/cpp` 1.1.6・`@codemirror/lang-cpp` 6.0.3・共通コアと画面は兄弟ディレクトリの worktree を `file:` で参照）
- 文書：[CLAUDE.md](../CLAUDE.md)（方針・注意・ルーチン）、[development-plan.md](development-plan.md)（フェーズ計画・Phase 0 で決めること）、この文書
- **コードはまだない**。`docs/adr/` も空
- GitHub のリポジトリ `tntetsu/CppVisualizer` は **private** で作った（公開するかは、JavaVisualizer と同じく Phase 4 のあとに決める）

Phase 0 の前に分かっていること：

- `@lezer/cpp` は、C の基本（配列・ポインタ・構造体・`malloc`・`printf`）と C++ の基本（クラス・参照・`new`/`delete`・`vector`・`cout`）を構文エラーなしで読める
- C で `new`・`class` を変数名にしたプログラム（`int new = 1;`）は読めない（構文エラーのノードになる）。扱いは Phase 0 で決める（development-plan 8 節の 5）

## 2. 次のセッションの最初にやること

1. **`gcc`・`g++`・`gdb` を入れる（人の作業）**：この環境（Ubuntu 24.04、WSL）には入っていない。入れるには `sudo` のパスワードが要るので、利用者に次を実行してもらう：
   ```bash
   sudo apt update && sudo apt install -y build-essential gdb
   ```
   入ったことを `gcc --version`・`g++ --version`・`gdb --version` で確かめる。CI（`ubuntu-latest`）には `gcc`・`g++` は最初から入っている（`gdb` は入れる手順が要る）
   - **済み（2026-11-26）**：gcc・g++ 13.3.0、gdb 15.1。C（`-std=c17 -Wall -g`）と C++ のコンパイル・実行、`sizeof(long)` が 8（LP64）、gdb のバッチモードと **Python の API が使える**ことを確かめた（変数の状態の比較の道具は、gdb の Python スクリプトで作れる見込み）
2. CLAUDE.md・development-plan.md を読む。JavaVisualizer の `docs/phase0-report.md`（Phase 0 の報告書の形）と `CLAUDE.md` の「Java で分かったこと」も読む
3. **Phase 0（スパイク）**を、次の順で進める（JavaVisualizer の Phase 0 と同じ流れ）：
   1. `@lezer/cpp` の木を見て、C の入門の構文がどう読めるかを確かめる（JavaVisualizer の Phase 0 の `@lezer/java` の評価と同じ）
   2. メモリのモデルを決める（development-plan 3.1 節）。小さく試してから ADR-002 にする
   3. `parse.js`（AST の変換）・`interpreter.js`（評価器）・`memory.js` を、変数・`if`・`for`・関数・配列・ポインタ・`printf` が動くところまで作る
   4. 共通コア（`Recorder`・`TraceDebugger`）と画面（言語プロファイル）に載せて、全 12 タブを見る。足りないもの（ポインタの矢印など）を洗い出す
   5. `gcc` との比較テスト（出力）と、`gdb` での変数の状態の取り出しを試す
   6. 報告書（`docs/phase0-report.md`）に、Go / No-Go と、Phase 1 で画面に足すものを書く

## 3. JavaVisualizer から写すもの

ファイルを写して、C/C++ 用に直すのが早い。直すときの注意も書く。

| 役割 | JavaVisualizer のファイル | 写すときの注意 |
|---|---|---|
| ビルド | `scripts/build.mjs` | サイトを 2 つ（`web/` に C++、`web/c/` に C）にする。サンプルも 2 組 |
| エンジンだけで実行 | `scripts/run.mjs` | |
| 全サンプル × 全タブのスクリーンショットとブラウザのエラー | `scripts/capture-spike.mjs` | ポートを変える（Java は 8126・8127 を使っている） |
| 画面の回帰テスト | `scripts/capture-dom.mjs`（`npm run test:dom`） | そのまま使える（HEAD を git worktree にビルドして並べる）。座標・px を取り除く正規化もそのまま |
| カバレッジの抜けの確認 | `scripts/coverage-check.mjs`（`npm run coverage:check`）、`tests/coverage-allowlist.json` | そのまま使える。allowlist は空（`{}`）から始める |
| 本物との比較（出力・例外・コンパイルエラー） | `tests/oracle.test.js`、`tests/tools/java-oracle.js` | `java Main.java` を `gcc` でのコンパイルと実行に置き換える。`tests/cases/*.c`・`tests/compile-errors/*.c` に足すと自動で比較に入る形にする |
| 変数の状態の比較 | `tests/line-state.test.js`、`tests/tools/TraceStates.java`（JDI）、`tests/tools/state-changes.js` | JDI の代わりに `gdb`。チェックポイントは「同じフレームで行が変わった最初の enter のイベント」と、メソッドに入った・抜ける所、呼んだ先から戻った所（行の途中）。値の書き方は両側でそろえる |
| 書式の大量比較 | `tests/format.test.js`、`tests/tools/FormatEcho.java` | `printf` の C の書式（`%g`・`%e` など）に直す |
| 英語の文面の漏れ | `tests/messages-en.test.js`、`src/engine/messages-en.js` | エラーを作る場所で日本語と英語（`gcc` の文面）を対にする |
| ADR の例のテスト | `tests/adr-examples.test.js` | |
| 本物と比べられない所の形のテスト | `tests/value-model.test.js` | 画面への値の見せ方（`valueModel`）、`%p` のアドレスの形など |
| デバッガー（ノードの分類） | `src/engine/java-debugger.js` | 「人」のステップで止まる所（`stopOnExit`・`call` など）。下の 4 節の注意 |
| 言語プロファイル | `src/lang/java.js`、`src/register-java.js`、`src/app.js` | C と C++ の 2 つ |
| CI とデプロイ | `.github/workflows/deploy.yml` | push ではテスト（`npm run coverage:check`）とビルドだけ、公開は手動（workflow_dispatch）。ビルドとデプロイは別のジョブにする。`gcc`・`gdb` を入れる手順を足す |

## 4. JavaVisualizer で分かったこと（同じ失敗を避ける）

画面・共通コアとの組み合わせ：

- コード表示のオレンジ（評価中の式）は、トレースのイベントの `end` で決まる。**`end` は式にだけ付け、文には付けない**
- 「人」のステップで止まってほしい所（ループ変数への代入・例外を捕まえた所など）は、専用のノード（`LoopBinding`・`CatchBinding` など）として記録し、ノードの分類（`stopOnExit`）と言語プロファイルの `traceRowTypes` に入れる
- 共通コアの「人」のステップは、**呼び出しの直後のノードを本体の始まり**とみなす。本体の最初のノードがそれ自身呼び出しだと止まらない（Java では、ラムダ式の本体を `LambdaBody` で包み、組み込みのメソッドから呼ぶ 1 回を `LambdaCall` にして直した。ADR-010）。C の関数ポインタ・`qsort` の比べる関数で同じことが起きる
- 画面が ESTree の名前で特別な扱いをしていることがある（制御フローのビューは `ArrowFunctionExpression` を、変数に入れたときだけ別の関数として描く）。合わないときは別の名前にする
- トレースのイベントの値は、その時点で複製して記録する（共通コアの ADR-017）。値の表現に新しい種類（ポインタ・構造体など）を足したら、スナップショットの複製（`createCloner` に渡す hook）にも足す。不変の値は複製しない
- 画面への値の見せ方（`valueModel`）は、ビューが `kind`（`sequence` は JS の配列であること）・`entries`・`label`・`brackets` などを尋ねる。値の種類を足したら全部に足し、`tests/value-model.test.js` で決めた形をテストにする

本物との比較：

- 期待値は人が書かず、本物の処理系に出させる。入力のプログラムは、機能の境目を狙って書く（Java の `HashMap` では、表が広がる所・1 か所に 9 個集まる所）
- 変数の状態の比較では、本物の側のぶれ（JDK の中から呼ばれるラムダ式のフレームが 2 回記録される、など）は、両側で比べない所を決めて記録する。比べる道具（JDI 側）にも誤りがありうる（JDK のクラスのフレームを記録していた、`keySet()` の中身を書けていなかった）
- 本物の値と違うことにしたもの（ハッシュ値・`Math.random()`）は、形（書き方）と「何度実行しても同じ」をテストにする。C では `%p` のアドレス・`rand()`・未初期化の値が当たる
- **カバレッジの抜けにテストを足すと、本物との食い違いがよく見つかる**（Java では 9 件。例外の文面・`printf` の途中までの出力・`Math.round(int)` の型など）。早いうちから `coverage:check` を回す

静的な検査：

- エラーを作る場所で、日本語の説明と本物の英語の文面を対にする（`compileError(日本語, loc, 英語)`）
- 型が分からない式は `null` とし、検査を見送る（誤ってエラーにしない）
- メソッドの呼び出しは、受け手の型を引数より先に求める（引数の中のラムダ式の型に使った。ADR-011）

進め方：

- フェーズごとに ADR と報告書を書き、CLAUDE.md と development-plan のステータスを更新する
- コミット・プッシュ・公開は、利用者に確認してから（「お願いします」と言われたら、その回の分を進める）
- 時間のかかるもの（`test:dom` は約 5 分）は、ローカルで動くスクリプトなので、クレジットの心配は小さい。結果は最後の数行だけを読む

## 5. 兄弟リポジトリ（2026-11-26 時点）

- 共通コア：`../JSInterpreter-core`（JSInterpreter の `feature/interp-core`）。タグ `multilang-core-2026.11.25.2`・`multilang-master-2026.11.25.2`
- 画面：`../JSVisualizer-multilang`（JSVisualizer の `feature/multilang`。最新 88da21c）。タグ `multilang-2026.11.26.2`
- C のために画面・共通コアを変えたら、新しいタグを付け、JS 版の画面（PyVisualizer の `scripts/capture-js-dom.mjs`）・Python 版・Java 版（JavaVisualizer の `npm test`・`npm run test:dom`）が変わらないことを確かめる
- PyVisualizer の `docs/multilang-plan.md` 4.3 節から、このリポジトリの計画書へのリンクを足す（「各リポジトリの計画書を作ったら、この文書からはその計画書へリンクする」の決まり。PyVisualizer の main を変えるので、利用者に確認してから）
