# ADR-034: queue・stack・priority_queue・set（`<queue>`・`<stack>`・`<set>`）を動かす

- ステータス: 採用（2026-12-13、田中さんが「残りは表の順番どおり pair から進めてください」と決めた順の、pair の次）
- 日付: 2026-12-13
- 元: 台帳 XR-049（キュー・スタック・優先度つきキュー・集合・順序つきの対応表を各言語でそろえる）。見せ方は JavaVisualizer の ADR-019（キュー・スタック・優先度つきキュー）にそろえる。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：授業でよく使うものだけでなく、開発でよく（ときどき）使うものも扱う側に数える

## 背景

幅優先探索（`queue`）・かっこの対応と深さ優先探索（`stack`）・ダイクストラ法（`priority_queue<pair<int, int>, vector<pair<int, int>>, greater<pair<int, int>>>`）・重複の除去（`set`）は、授業でも開発でもよく使う。エンジンは `vector`・`map`・`pair`（ADR-033）は動かしていたが、`#include <queue>` で「ヘッダー <queue> はまだ対応していません」と言っていた。

## 決定

1. **4 つの型を、vector と同じ「要素の並び」の値として持つ**（型に種類の印を付ける）。写す・代入する・引数に渡す・画面に見せるのは vector の仕組みのまま。使えるメソッド・`[ ]`・範囲 for は、静的な検査が種類で分ける
2. **並びの順は本物の中身の順**（gdb で見える順。JavaVisualizer の ADR-019 と同じ考え方で、先頭・上の印は付けない。画面の部品は変えない）
   - `queue`：先頭（次に `pop` されるもの）が左
   - `stack`：下から上（右端が上。次に `pop` されるものが右）
   - `priority_queue`：ヒープの配列の順（小さい順・大きい順に並べ直さない）。`push`・`pop` は libstdc++ と同じ `push_heap`・`pop_heap` の手順で並べ替えるので、`pop` のたびに並びが入れ替わるのが本物と同じに見える。`(v.begin(), v.end())` から作るときは `make_heap`
   - `set`：比べ方の順（同じ値は 1 つだけ）
   - 型の欄は `queue<int>`・`stack<char>`・`priority_queue<int>`・`priority_queue<int, vector<int>, greater<int>>`・`set<int>`・`set<int, greater<int>>`
3. **使えるもの**
   - `queue`：`push`・`emplace`・`pop`・`front`・`back`・`size`・`empty`
   - `stack`：`push`・`emplace`・`pop`・`top`・`size`・`empty`
   - `priority_queue`：`push`・`emplace`・`pop`・`top`・`size`・`empty`。比べ方は `less<T>`（既定。大きいものが先頭）と `greater<T>`（小さいものが先頭）。2 つ目の型引数は `vector<T>`
   - `set`：`insert`・`emplace`・`erase(値)`（消した数を返す）・`count`・`clear`・`size`・`empty`・範囲 for（要素はいつも const）。比べ方は `less<T>`・`greater<T>`
   - 作り方：空・写す（`queue<int> r = q;`）・`set<int> s = {3, 1, 2};`・`set<int> s(v.begin(), v.end());`・`priority_queue<int> pq(v.begin(), v.end());`
   - `front()`・`back()`・`top()`（`queue`・`stack`）は書き換えられる（`q.front() = 5;`）。`priority_queue` の `top()` は const
   - `priority_queue`・`set` の要素にできるのは、数・文字・文字列・`pair`（`first`・`second` が数・文字列・pair のもの）
4. **空の `queue`・`stack`・`priority_queue` の `pop`・`front`・`back`・`top` は、未定義動作として止めて説明する**（本物は結果が決まらない。vector の空の `pop_back` と同じ扱い）
5. **書き方の誤りは g++ と同じ文面で止める**：`q[0]`（`no match for 'operator[]'`）・`for (int x : q)`（`no matching function for call to 'begin(std::queue<int>&)'`）・本物にないメソッド（`'class std::queue<int>' has no member named 'top'`）・`for (int &x : s)`（set の要素は const）・`cout << q`・`queue<int> q = {1, 2};`・`q.pop(1)`・const の queue への `push`・const の set への `insert`・型の合わない値の `push`・`insert`・`pq.top() = 2`
6. **広げないもの**（「まだ対応していません」と言う）：
   - イテレーターを使うもの：`s.find(x)`・`*s.begin()`・`s.lower_bound(x)`・`s.insert(x).second`（イテレーターは台帳 XR-048 で扱う。あるかどうかは `s.count(x)` で調べられる）
   - `swap`、`stack<int, vector<int>>` などの 2 つ目の型引数（中の入れ物）、`queue<int> q({1, 2, 3})`
   - 自分で書いた比べ方の型（`struct Cmp { bool operator()(…) const; }`）と、`operator<` を書いた構造体を要素にすること（`priority_queue<Node>`）。数・文字列・pair の比べ方の決まり（`less`・`greater`）だけを本物どおりに作り、利用者の関数をヒープの手順の途中で呼ぶ形は、次の段階で決める
   - `deque`・`multiset`・`unordered_set`・`unordered_map`（ヘッダー・テンプレートとして「まだ対応していません」）
   - 範囲 for の外の構造化束縛の宣言 `auto [d, u] = pq.top();`（ADR-029 の決定 6 のまま。→ ADR-035 で動くようにした）
   - 範囲 for の `{ … }`（`for (int x : {5, 1, 4})`）。g++ は通すが、エンジンはこれまで誤りと言っていた（このとき見つけた。「まだ対応していません」に直した。`tests/unsupported/range_for_brace.cpp`）
7. **気づいている違い**：`queue` の `pop` で消えた要素を指す参照（`int &r = q.front(); q.pop();` のあとの `r`）は、本物では未定義動作だが、エンジンは次の先頭の要素を読んでしまい、止めない。`vector` の `pop_back` のあとの参照は、範囲の外として止める

## 利用者に見える例（tests/adr-examples.test.js の ADR-034 例 1〜5）

例 1：次のプログラムは、g++ と同じく `1 2 3`・`1`・`5 4 1`・`1 3 4 5` と書く。

```cpp
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    queue<int> q;
    q.push(1);
    q.push(2);
    q.push(3);
    while (!q.empty()) {
        cout << q.front() << " ";
        q.pop();
    }
    cout << endl;
    stack<char> s;
    for (char c : string("(())")) {
        if (c == '(') s.push(c); else s.pop();
    }
    cout << s.empty() << endl;
    priority_queue<int> pq;
    int xs[] = {5, 1, 4};
    for (int x : xs) pq.push(x);
    while (!pq.empty()) {
        cout << pq.top() << " ";
        pq.pop();
    }
    cout << endl;
    set<int> seen = {5, 3, 5, 1};
    seen.insert(4);
    for (int x : seen) cout << x << " ";
    cout << endl;
    return 0;
}
```

例 2：`5`・`1`・`4`・`2`・`3` の順に `push` した `priority_queue<int> pq` は、変数のビューで `{5, 3, 4, 1, 2}`（ヒープの配列の順。gdb と同じ）と見え、型の欄は `priority_queue<int>`。`1`・`2`・`3` を `push` して 1 回 `pop` した `queue<int> q` は `{2, 3}`、`1`・`2`・`3` を `push` した `stack<int> st` は `{1, 2, 3}`（右端が上）、`{5, 3, 5, 1}` で作った `set<int>` は `{1, 3, 5}`。`priority_queue<int, vector<int>, greater<int>>` の型の欄はそのとおりに書く。

例 3：書き方の誤りは g++ と同じ文面で止める。`cout << q[0];` → `no match for 'operator[]' (operand types are 'std::queue<int>' and 'int')`、`for (int x : q)` → `no matching function for call to 'begin(std::queue<int>&)'`、`q.top()` → `'class std::queue<int>' has no member named 'top'`。

例 4：空の `queue` の `pop()`・空の `stack` の `top()`・空の `priority_queue` の `top()` は、未定義動作として止め、「空の queue の pop を使おうとしました（使う前に empty() で確かめます）」のように説明する。

例 5：`s.find(1)`・`q.swap(r)`・`priority_queue<Node>`（`operator<` を書いた構造体）・自分で書いた比べ方の型は「まだ対応していません」と言う（誤りとは言わない）。

## テスト

- 本物と比べる：`tests/cpp-cases/41_queue_stack_set.cpp`（g++ の出力と、gdb の変数の状態の変化。gdb の側は libstdc++ の表示の仕組みで要素の並びを読む。`priority_queue` のヒープの配列の順も gdb と同じ）
- g++ と同じエラー：`tests/cpp-compile-errors/adapter_*.cpp`（21 本）
- まだ対応していないもの：`tests/unsupported/adapter_*.cpp`（9 本）
- 未定義動作：`tests/ub.test.js` の「ADR-034」の 8 つ
- 例 1〜5：`tests/adr-examples.test.js`（直す前のコードで失敗することを確かめた）

## 追記（2026-12-13、ADR-035）

`auto [d, u] = pq.top();`（範囲 for の外の構造化束縛の宣言）は ADR-035 で動くようにした。例 5 のテストでは、この書き方を「まだ」から外し、動くことを確かめる形にした（`tests/adr-examples.test.js` の ADR-034 例 5）。

## 追記（2026-12-13、ADR-036）

決定 6 の残りのうち、`operator<` を書いた構造体の要素と、自分で書いた比べ方の型（`operator()` を書いた構造体）は ADR-036 で動くようにした（比べ方は本物と同じ回数・同じ順に呼ぶ。`set` は libstdc++ と同じ赤黒木の形を持つ）。例 5 のテストはこの 2 つを「まだ」から外し、動くことを確かめる形にした。「まだ」のテストの adapter_custom_cmp・adapter_struct_elem は消した。

## 追記（2026-12-13、ADR-038）

決定 6 の残りのうち、`set` の `find`・`begin`・`end`・`lower_bound`・`upper_bound`・`erase(it)` と、どの `vector` のイテレーターの範囲からでも `set`・`priority_queue` を作ることは、[ADR-038](ADR-038-iterators.md)（イテレーター）で動くようにした。例 5 のテストは「まだ」の例を `s.equal_range` に替え、`s.find` が動くことを確かめる形にした。「まだ」のテストの adapter_set_begin・adapter_set_find・adapter_range_other は消した。
