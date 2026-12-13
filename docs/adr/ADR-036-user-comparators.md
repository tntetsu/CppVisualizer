# ADR-036: priority_queue・set の自分で書いた比べ方（operator< を書いた構造体・比べ方の型）を動かす

- ステータス: 採用（2026-12-13、田中さん「はい、比べ方と operator< の構造体から進めてください」）
- 日付: 2026-12-13
- 元: ADR-034 の決定 6 で残した「自分で書いた比べ方の型・`operator<` を書いた構造体の要素」（台帳 XR-049。ダイクストラ法の `priority_queue<Node>`・`set<Point>` の定番の書き方）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

ADR-034 で動かした `priority_queue`・`set` は、比べ方が `less`・`greater` で、要素が数・文字列・pair のときだけだった。開発（と競技プログラミング）では、`operator<` を書いた構造体を `priority_queue` に入れる（`struct Node { int d, v; bool operator<(const Node &o) const; }`）、比べ方の型を書く（`struct Cmp { bool operator()(…) const; }`）のがふつうの書き方である。

自分で書いた比べ方は利用者のコードなので、ステップ実行で中に入れ、呼ばれる回数と順も見える（gdb で比べると、比べ方の関数のフレームが現れるたびに引数の値が記録される）。そのため、本物と同じ回数・同じ順に呼ばなければならない。`priority_queue` は ADR-034 で libstdc++ と同じヒープの手順（`push_heap`・`pop_heap`・`make_heap`）にしてあるので、そのまま呼べばよい。`set` は、本物は赤黒木で比べる。ADR-034 のエンジンは並びの二分探索で探していたので、呼ぶ順が本物と違う。

## 決定

1. **要素の型の比べ方**：`priority_queue<Node>`・`set<Node>`（`less`）は `operator<`、`greater<Node>` は `operator>` で比べる。メンバー（`const` のもの）でも、ふつうの関数（`bool operator<(const Point &a, const Point &b)`）でもよい
2. **比べ方の型**：`priority_queue<T, vector<T>, Cmp>`・`set<T, Cmp>` の `Cmp` は、要素を 2 つ受け取って真偽を返す `operator()` を持つ構造体。型の欄は `priority_queue<int, vector<int>, Desc>`・`set<string, ByLen>` と書く
3. **比べ方は本物と同じ回数・同じ順に呼ぶ**。比べ方の関数の中で止まり、呼び出し元は `push`・`insert` などの行（sort の比べ方の関数と同じ。ADR-010 の追記・ADR-014）
   - `priority_queue`：ADR-034 のヒープの手順のまま。取り出した値は、本物の `std::move` と同じく動かした元を空にする（比べ方の関数の中で止まると、途中のヒープの配列が本物と同じに見える。sort と同じ）
   - `set`：libstdc++ と同じ赤黒木の形を持つ（新しい `src/engine/rbtree.js`。挿入・削除のあとの組み替えは libstdc++ の `tree.cc` を写した）。比べる順は `bits/stl_tree.h` のとおり：`insert`・`emplace` は `_M_get_insert_unique_pos` と `_M_insert_`、`erase` は `equal_range`（g++ は `pair(lower_bound, upper_bound)` の引数を右から求めるので、上の端を先に探す）、`count` は `find`、`{ }`・範囲から作るときは `end()` を手がかりにした挿入。画面の要素の並びは木の中順。set を写す・代入するときは木の形も写す（本物の `_M_copy` と同じ）
   - g++ 13 は、文字列リテラルだけの `{ }`（`set<string, ByLen> s = {"apple", "kiwi"};`）を `const char*` の範囲として渡す（`initializer_list<string>` を作らない最適化）。このときは `end()` を手がかりにしない挿入になるので、エンジンも合わせる（gdb で比べて見つけた）
4. **誤りは g++ と同じ文面**。g++ は比べ方を使う所（`push`・`pop`・`emplace`・`insert`・`erase`・`count` と、`{ }`・範囲から作るとき）で確かめ、宣言だけなら誤りにしない。文面はライブラリの中の誤りで、行は利用者のプログラムの使った所：`operator<` がない・`const` がない（`no match for 'operator<' (operand types are 'const Node' and 'const Node')`）、`greater` で `operator>` がない、比べ方の型の `operator()` の引数が合わない（`no match for call to '(Cmp) (int&, int&)'`）、`set` の比べ方の型の `operator()` に `const` がない（`static assertion failed: comparison object must be invocable as const`）。比べるテスト（`tests/compile-errors.test.js`）は、g++ の最初の誤りがヘッダーの中なら、その前の `required from here` の行を使う
5. **広げないもの**（「まだ対応していません」と言う）：ラムダ式の比べ方（`decltype(cmp)`）、関数へのポインタの比べ方、フィールド・デストラクタのある比べ方の型、比べ方のオブジェクトを渡して作ること（`set<int, Cmp> s(Cmp{})`）、コピーのコンストラクタ・デストラクタを書いたクラスの要素（ライブラリが作るコピーの呼び出しを本物どおりに見せられない。sort と同じ）、`map` の構造体のキー（ADR-034 のまま）
6. **このとき見つけて直した前からの抜け**：
   - コンストラクタのない構造体の `emplace`・`emplace_back` に同じ型の値を 1 つ渡す書き方（`pq.emplace(Node{3, 5})`）を誤りと言っていた → 写して入れる（g++ と同じ）
   - `decltype(x)` を構文エラー（`expected declaration specifiers before 'decltype(x)'`）と言っていた → 「まだ対応していません」
   - 添字の `{ }`（`m[{1, 2}]`。map の pair のキー）を構文エラーと言っていた → 「まだ対応していません」

## 利用者に見える例（tests/adr-examples.test.js の ADR-036 例 1〜4）

例 1：次のプログラムは、g++ と同じく `1:4 2:2 5:1 7:3 7`・`fig kiwi apple 8` と書く（最後の数は比べ方を呼んだ回数。本物と同じ回数だけ呼ぶ）。

```cpp
#include <iostream>
#include <queue>
#include <set>
#include <string>
using namespace std;
int calls = 0;
struct Node {
    int d;
    int v;
    bool operator<(const Node &o) const {
        calls++;
        return d > o.d;
    }
};
struct ByLen {
    bool operator()(const string &a, const string &b) const {
        calls++;
        return a.size() < b.size();
    }
};
int main() {
    priority_queue<Node> pq;
    pq.push({5, 1});
    pq.push({2, 2});
    pq.push({7, 3});
    pq.push({1, 4});
    while (!pq.empty()) {
        cout << pq.top().d << ":" << pq.top().v << " ";
        pq.pop();
    }
    cout << calls << endl;
    calls = 0;
    set<string, ByLen> words;
    words.insert("kiwi");
    words.insert("apple");
    words.insert("fig");
    words.insert("pear");
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << calls << endl;
    return 0;
}
```

例 2：例 1 をステップ実行すると、`pq.push({2, 2});` の行から比べ方の関数 `Node::operator<` に入る（呼び出し元は `main` の `push` の行）。`words.insert("apple");` の行からは `ByLen::operator()` に入る。最後まで進めると、変数のビューの `words` は `{"fig", "kiwi", "apple"}`（比べ方の順）、型の欄は `set<string, ByLen>`。

例 3：書き方の誤りは g++ と同じ文面で止める。`operator<` のない `Node` の `priority_queue<Node> pq; pq.push({1, 2});` → `no match for 'operator<' (operand types are 'const Node' and 'const Node')`（`push` の行）、`set<int, Cmp>` の `Cmp` の `operator()` に `const` がない → `static assertion failed: comparison object must be invocable as const`、`priority_queue<int, vector<int>, Cmp>` の `Cmp` が `Node` を受け取る → `no match for call to '(Cmp) (int&, int&)'`。

例 4：ラムダ式の比べ方（`priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);`）・フィールドのある比べ方の型・`set<int, Cmp> s(Cmp{});` は「まだ対応していません」と言う（誤りとは言わない）。

## テスト

- 本物と比べる：`tests/cpp-cases/43_user_compare.cpp`（g++ の出力と、gdb の変数の状態の変化。比べ方の関数のフレームの引数の値の列も含めて 325 件が同じ。`priority_queue<Node>`・`greater<Task>`（`operator>`）・`Desc` の範囲から作る `priority_queue`、`set<string, ByLen>`（文字列リテラルの `{ }`）・`set<Point>`（ふつうの関数の `operator<`。insert・erase・写してから insert・erase）・`set<int, Desc>` の範囲から作る set・clear）
- g++ と同じエラー：`tests/cpp-compile-errors/cmp_*.cpp`（13 本）
- 赤黒木：`tests/rbtree.test.js`（乱数で作った insert・erase・count を、比べ方の呼ばれた順のハッシュで g++ と比べる。4 通り。削除のあとの組み替えのすべての通りに届く）
- まだ対応していないもの：`tests/unsupported/cmp_*.cpp`（6 本）・`decltype.cpp`・`subscript_brace.cpp`。ADR-034 の `adapter_custom_cmp.cpp`・`adapter_struct_elem.cpp` は動くようになったので消した
- 例 1〜4：`tests/adr-examples.test.js`（直す前のコードで失敗することを確かめた）。同じプログラムを 1 つのプロセスで 2 回動かすテストも足した（`greater<Task>` の型を名前で使い回していて、2 回目の実行で前の実行の構造体を指していた。画面で実行し直すときも同じ。types.js の comparatorType を型そのもので使い回すように直した）。ADR-034 例 5 の「まだ」の確かめは、この ADR に合わせて直した

## 追記（2026-12-13、ADR-037）

決定 5 の「広げないもの」のうち、ラムダ式の比べ方（`decltype(cmp)` を比べ方の型引数にして、`pq(cmp)`・`s(cmp)` とラムダ式を渡して作る）は ADR-037 で動くようにした。例 4 のテストはラムダ式を「まだ」から外し、動くことは ADR-037 例 1〜3 で確かめる。`tests/unsupported/cmp_decltype_lambda.cpp` は、残した「`(cmp)` のほかの形で作る」に直した。ラムダ式でない変数の `decltype` は、決定 6 のとおり「まだ」のまま。
