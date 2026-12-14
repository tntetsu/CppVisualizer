# 引継ぎ

この文書には**今の状態だけ**を書く（次のセッションが、これだけを読んで始められるように）。応答を終える前に「0. 最新」を書き直す（Stop の hook `.claude/hooks/handoff-gate.py` が強制する。HAR-020）。セッションが変わったら、古い「0. 最新」は [handoff-history.md](handoff-history.md) の先頭へ移す。この文書に `## 0` の節は 1 つだけ、全体で 80 行まで（`tests/docs.test.js` が強制する。HAR-021）。

JavaVisualizer から写したファイルの対応表と、写すときの注意は [handoff-history.md](handoff-history.md) の「3. JavaVisualizer から写すもの」「4. JavaVisualizer で分かったこと」。

## 0. 最新（2026-12-14。関数を渡すアルゴリズムと <numeric>（ADR-045）。その前は同じ日の map の pair・構造体のキー（ADR-044）・0.1.15 の公開、deque（ADR-043）・0.1.14 の公開。それより前の項目は handoff-history.md の先頭）

### 今の状態

- **関数を渡すアルゴリズムと <numeric>（ADR-045。田中さん「すべて案の通りお願いします」）＝ コミット 85d0218・push していない**（確認：coverage は理由のない行 0、test:dom は 61 本・4331 件同じ、mutation は変わった 65 通りすべてを見つけた）。使えるもの：find_if・find_if_not・count_if・all_of・any_of・none_of・for_each・transform・remove_if・fill・copy・remove・unique・accumulate・iota・gcd・lcm（check.js の algo2Func・algoCallable・algoWritable、interpreter.js の algoRange・callAlgoFn・algo2Call、parse.js の numeric と `::` を Unsupported に）。渡した関数は site 'library' で呼ぶ。題材 54（g++・gdb と同じ）、compile-errors 11、ub 8、unsupported 8（algo_find_if.cpp を algo_copy_if.cpp に替えた）・cpp.test に関数へのポインタ、ADR-045 例 1〜3（直す前で落ちることを確かめた）、mutation 13 通り。gdb の道具は vector・deque でも読めないコンテナを飛ばす。ADR-030 例 1・ADR-038 例 4 の「まだ」の関数を stable_sort・copy_if に替えた（ADR の本文にも追記）。library-limits.json を classify で書き直した（関数 31・まだ 5）。同じ日に比較表を直した（agentic-coding-notes の 605be43。push しない）。比較表の「列の高階の処理」も直した（agentic-coding-notes の f25ec8f。push しない）。田中さん「おねがいします」で push・0.1.16 の公開を進め、**公開まで済んだ**：版のコミット 4df2b78（3 つの確認は通った）と 85d0218 を push、CI run 49203147938 success、Release cpp-interpreter-v0.1.16（compare-lib-release は 284 件のうち新しい題材 54 の 2 件だけが違う）、公開の run 49203940923 success（Pages の lib/c-・cpp-interpreter-0.1.16.js は 200 で dist/ と同じバイト、Pages のファイルで count_if・accumulate が動く）。この結果の書き込みはコミットしていない（次の作業と一緒に。HAR-028）
- **vector の要素のデストラクタ（ADR-047。田中さん「要素のデストラクタが呼ばれない抜けをなおしてください」）＝ コミット cf68b8a（push していない）**。デストラクタを書いたクラスの vector・deque・queue・stack で、要素のデストラクタを libstdc++ と同じ時点・同じ順に呼ぶ（pop_back・clear・erase（元の最後の要素を壊す）・resize・スコープの終わり・領域の取り直し（reserve も）・insert／resize(n, x) の一時的な写し・deque の erase の端・写す代入／移す代入・値の引数・関数が返した使い捨て・vector のフィールド・グローバル）。あわせて直した前からの抜け：vector<C> v(n)・resize(n) で引数のないコンストラクタを呼ばない、for (C x : v) の x を壊さない、push_back(f()) の一時的なクラスの値を移さない、string・vector・map の使わない変数に g++ が言わない注意を出す。map の値に入れるのは「まだ」。題材 57（g++・gdb 90 件と同じ）、ADR-047 例 1〜4（直す前で落ちることを確かめた）、unsupported 2、cpp.test 3、わざと壊す確認 15 通り。確認：coverage は理由のない行 0、test:dom は 61 本・4331 件同じ、mutation は 169 通りすべて見つけた。文書（library 日英・README 日英・C++ マニュアル日英・開発計画・印 ADR-047・ADR-046 決定 11 の追記）も済み
- **スマートポインタと std::move（ADR-046。田中さん「おねがいします」）＝ 作ってコミットした。push していない**。エンジン（types・parse・check・interpreter・memory・c-debugger・notices・std-names・lang/c.js の label）、題材 55・56（g++・gdb と同じ）、compile-errors 20・unsupported 8・ub 9、ADR-046 例 1〜5（直す前で落ちることを確かめた）、cpp.test、わざと壊す確認（mutation）13 通り、gdb の道具（trace_states.py・state-changes.js）、library-limits.json（関数 32・まだ 4）。文書（library.md 日英・README 日英・C++ マニュアル日英・開発計画・反映済みの印 ADR-046）も直した。値はふつうのポインタ、HEAP の箱の見出しに `make_shared Item (use_count 2)`（画面の部品は変えない）。あわせて `p->size()`（string・vector を指すポインタ）と `new string("ab")` の誤ったエラーを直した。**3 つの確認（coverage・test:dom・mutation）を同時に流した**。coverage は 3 件落ちた：反映済みの印（流している途中で上げたため。今は通る）、`<memory>` だけで `int32_t` などが使えるのが g++ と違った（std-typedefs.js に memory を足して直した。今は通る）、ui-deep-recursion の時間切れ（同時に流した負荷とみる。未確認）。1 回目の test:dom は 61 本・4331 件すべて同じ（途中でソースを変えたので印は書かれず）、mutation は変わった 221 通りすべてを見つけた。流し直しで test:dom は同じ（印あり）、mutation は 6 通りすべて見つけた（印あり）。coverage は英語のマニュアルのコードの順を直したあと、理由のない行が 2 行出た（smartCall の守りの行は coverage-allowlist.json に理由を登録、数の move は cpp.test.js に g++ と比べるテストを足した）。流し直した coverage は理由のない行 0（印あり）。3 つの確認がそろったのでコミット aa2e7b7（push していない）。比較表は agentic-coding-notes の ce4d0ff（push しない）。push・0.1.17 の公開を田中さんに尋ねている。前からの抜け（デストラクタを書いたクラスの vector は要素のデストラクタを呼ばない。ADR-046 決定 11）を直すかも尋ねる。
- **map の pair・構造体のキー（ADR-044）＝ コミット 33360dd（engine）・271b48f（lib 0.1.15）を push、CI run 49190711224 success、Release cpp-interpreter-v0.1.15、公開の run 49191247816 success**（lib/c-・cpp-interpreter-0.1.15.js は 200）。台帳 XR-049 は agentic-coding-notes の cbc54cf、比較表は 605be43（どちらも push しない）

### 次のセッションの最初にやること

1. `git status -sb`（このリポジトリと `../agentic-coding-notes`）で、push していないものを確かめる（agentic-coding-notes は cbc54cf・605be43・f25ec8f などが push 前。いつもどおり push しない）。push・公開は田中さんに確認を取ってから
2. ADR-045 と 0.1.16 は公開まで済んだ（85d0218・4df2b78）
3. **0.1.17 の版のコミットを用意している（2026-12-14 のセッション。コミットはまだ）**：version.js・README 日英・library.md 日英（「次の版」を 0.1.17（2026-12-14）に、`<memory>` を「0.1.17 から」に）・example.html・c-/cpp-interpreter.js を 0.1.17 に書き換え、3 つの確認（coverage・test:dom・わざと壊す確認（mutation））を同時に流している。通ったら版のコミットを作り、aa2e7b7・cf68b8a・版のコミットの push と Release・公開を田中さんに尋ねる（いつもの手順）。agentic-coding-notes の比較表はスマートポインター済み（ce4d0ff。push しない）。最後にスレッド（台帳 XR-053）
4. 前から気づいている小さなずれ（直すかは田中さんに尋ねる）：sort の比べ方に引数の数の違う関数へのポインタを渡したときの英語の文面が g++（too few arguments to function）と違い、型の書き方に空白が 2 つ入る（gppTypeName の関数へのポインタ。ADR-045 決定 9）。比べ方の中の未初期化の説明の名前が `[0].y` になる（ADR-044 決定 6）
5. 台帳の「まだ」の項目：XR-001（学期後のマージ）・XR-009（ハーネスの共有の置き場、学期後）・XR-053（スレッド）

### 利用者とのやり取りで決まっていること

- push・タグの push・公開は、その回ごとに利用者の許可を取る（「はい，進めてください」「プッシュしてください」のように明示されたら、その回の分だけ進める）
- 説明では `mutation:check` を「わざと壊す確認（mutation）」と両方書く
- 報告は平易な日本語で、何ができるようになったか → 確認 → 途中で直したこと → 残った課題 → 確認したいこと、の順
