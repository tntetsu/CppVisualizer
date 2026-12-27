# ADR-038: vector・string・map・set のイテレーターを変数に入れて使う（使えなくなったイテレーターは未定義動作として止める）

- ステータス: 採用（2026-12-13、田中さん「イテレーターから進めてください」）
- 日付: 2026-12-13
- 元: 台帳 XR-048（自分の型を反復可能にする。C++ の分）。C++ では、その前にイテレーターそのものが動かなかった（`auto it = v.begin();` は ADR-030 で「まだ対応していません」にしただけ）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

C++ では、`for (auto it = v.begin(); it != v.end(); ++it)`・`auto it = m.find(k); if (it != m.end())`・`v.erase(it)`・`*max_element(v.begin(), v.end())` のように、イテレーターを変数に入れて使う書き方を、授業でも開発でもよく使う。台帳 XR-048 の「自分の型を範囲 for で回す」も、`begin()`・`end()` が返すイテレーターの上に立つ。

イテレーターには、ポインタと同じ落とし穴がある。`end()` の位置には要素がない。`push_back` で領域を取り直したり、`erase` で要素をずらしたりすると、前に取ったイテレーターは使えなくなる（本物では結果が決まらない）。初学者がよく踏むので、まねずに見つけて説明したい。

田中さんが選んだこと（2026-12-13）：

- **2 段に分ける**。1 段目（この ADR）は、`vector`・`string`・`map`・`set` のイテレーターを変数に入れて使うこと。2 段目（ADR-039）は、自分のクラスに `begin()`・`end()` を書いて範囲 for で回すこと
- **見せ方はポインタと同じ矢印**。`map`・`set` のイテレーターも、指す要素へ矢印を引く。`end()` は矢印を引かず、文字で `v.end()` と書く

## 決定

1. **イテレーターの型**：`vector<int>::iterator`・`vector<int>::const_iterator`・`string::iterator`・`map<K, V>::iterator`・`set<T>::iterator` と書ける。`auto it = v.begin();` の型の欄は `vector<int>::iterator`。`vector`・`string` のイテレーターは整数を足す・引く・イテレーターどうしの引き算・`<` などで比べることができる。`map`・`set` のイテレーターは `++`・`--`・`==`・`!=` だけ（g++ と同じ）。`set` のイテレーターと `const_iterator` が指す要素には書き込めない
2. **使えるメンバー関数と関数**：
   - `vector`：`begin`・`end`・`cbegin`・`cend`・`erase(it)`・`erase(first, last)`・`insert(it, x)`・`insert(it, n, x)`・`reserve`・`capacity`
   - `string`：`begin`・`end`・`cbegin`・`cend`
   - `map`・`set`：`begin`・`end`・`cbegin`・`cend`・`find`・`lower_bound`・`upper_bound`・`erase(it)`
   - `<algorithm>`：`find`・`count`・`max_element`・`min_element`・`lower_bound`・`upper_bound`・`binary_search`（範囲は `vector`・`string` のイテレーターか配列のポインタ）。`sort`・`reverse` は、イテレーターの途中からの範囲（`sort(v.begin() + 1, v.end())`）と `string` の範囲も並べる
   - `<iterator>`：`distance`・`next`・`prev`・`advance`
   - 範囲から作る `set`・`priority_queue`（ADR-034）は、どの `vector` のイテレーターの範囲からでも作れる
3. **見せ方**（メモリのビュー）：`vector` のイテレーターはポインタと同じく、指す要素へ矢印を引き、値の欄は `→v[1]`。`map` は `→m["b"]`、`set` は `→s{4}` と書き、指す要素へ矢印を引く。`end()` は矢印を引かず `v.end()`。`string` は名前のない 1 つの値なので、中身で `→"abc"[1]`・`"abc".end()` と書く（矢印は引かない）。指していた要素を `erase` で消した `map`・`set` のイテレーターは `m.?`（[ADR-050](ADR-050-stale-vector-pointers.md) で、使えなくなったイテレーターはすべて `(invalid)` に変え、`vector` の矢印も消すようにした）
4. **未定義動作として止めるもの**（英語は、libstdc++ の検査版 `-D_GLIBCXX_DEBUG` と同じ文面）：
   - `end()` の位置のイテレーターの要素を使う（`*it`・`it->x`）、`end()` から先へ・`begin()` より前へ動かす、範囲の外へ動かす（`v.begin() + 5`）
   - 使えなくなったイテレーターを使う。`vector` は、領域を取り直す `push_back`・`insert`・`reserve`・`resize` のあとは全部、取り直さないときは変えた位置から後ろが使えなくなる（`erase`・`insert`・`pop_back` も同じ）。**容量は libstdc++ と同じ増え方**（足りなくなったら、今の数と足す数の大きいほうだけ増やす。`reserve` はその数）で決めるので、`reserve` したあとの `push_back` は前のイテレーターを壊さない。`map`・`set` は、指していた要素を `erase` で消したときだけ
   - 値を入れていないイテレーターを使う、別々のコンテナのイテレーターを比べる・範囲にする、`erase(end())`、ほかのコンテナのイテレーターで `erase`・`insert` する
   - 並んでいない範囲に `lower_bound`・`upper_bound`・`binary_search` を使う（`elements in iterator range [first, last) are not partitioned by the value __val.`）
5. **コンパイルエラーは g++ と同じ文面**。g++ はイテレーターの型の書き方を、名前で書いた型（`v.begin()` の結果・`set<int>::iterator it` と宣言した変数）では `'std::vector<int>::iterator'`（`map`・`set` は `{aka 'std::_Rb_tree<…>::iterator'}` 付き）、`auto` で受けた変数・演算の結果では `'__gnu_cxx::__normal_iterator<int*, std::vector<int> >'` と書き分ける。エンジンも同じに書き分ける
6. **広げないもの**（「まだ対応していません」と言う）：逆向きのイテレーター（`rbegin`・`rend`・`reverse_iterator`）、範囲や `{ … }` を入れる `insert`、条件・比べ方の関数を渡すアルゴリズム（`find_if`・`count_if`・`max_element(…, cmp)` など）、要素が構造体の `find` など、`map`・`set` の `equal_range`・`insert` の戻り値。`swap(v, w)` の前に取ったイテレーターを `swap` のあとに使うこと（本物では相手のコンテナの要素へ移って使えるが、エンジンは中身を写して入れ替えるのでまねない。使った所で「まだ対応していません」と言い、未定義動作とは言わない）
7. **見つけないもの**（限界）：`string` のイテレーターは、文字を足したあとに使えなくなることを見つけない（`string` の容量はまねない）。`set` に数を入れ直すと、前に同じ値を指していたイテレーターが使えるように見えることがある（要素を値で見分けるため）

## 利用者に見える例（tests/adr-examples.test.js の ADR-038 例 1〜4）

例 1：次のプログラムは、g++ と同じく `2 80`・`2`・`b 20`・`7 2` と書く。

```cpp
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
#include <algorithm>
using namespace std;
int main() {
    vector<int> v = {3, 8, 5, 8};
    for (auto it = v.begin(); it != v.end(); ++it) {
        *it = *it * 10;
    }
    auto f = find(v.begin(), v.end(), 50);
    cout << (f - v.begin()) << " " << *max_element(v.begin(), v.end()) << endl;
    for (auto it = v.begin(); it != v.end();) {
        if (*it == 80) {
            it = v.erase(it);
        } else {
            ++it;
        }
    }
    cout << v.size() << endl;
    map<string, int> m = {{"b", 2}, {"a", 1}};
    auto mi = m.find("b");
    mi->second = 20;
    cout << mi->first << " " << m["b"] << endl;
    set<int> s = {7, 2, 9};
    auto si = s.lower_bound(5);
    cout << *si << " " << *s.begin() << endl;
    return 0;
}
```

例 2：`vector<int> v = {10, 20, 30}; auto it = v.begin() + 1; auto e = v.end();` のあと、メモリのビューでは `it` の値は `→v[1]` で、`v` の 1 番の要素へ矢印が出る。`e` は `v.end()` で、矢印は出ない。`auto mi = m.find("b");` は `→m["b"]`、`set<int> s = {4, 8}; auto si = s.begin();` は `→s{4}` で、それぞれ指す要素へ矢印が出る。型の欄は `vector<int>::iterator`。

例 3：`vector<int> v = {1}; auto it = v.begin(); v.push_back(2); cout << *it;` は「使えなくなったイテレーターを使おうとしました」で止まる（英語は `attempt to dereference a singular iterator.`）。`*s.find(5)`（見つからない）は「end() の位置のイテレーターが指す要素を使おうとしました」（`attempt to dereference a past-the-end iterator.`）。`v.reserve(4)` のあとなら、`push_back` をしても前のイテレーターをそのまま使える（`1` と書く）。

例 4：`v.rbegin()`、`v.insert(v.end(), w.begin(), w.end())`、`max_element(v.begin(), v.end(), [](int a, int b) { return a > b; })`、`find_if(…)` は「まだ対応していません」と言う（`find_if` は [ADR-045](ADR-045-algorithms-with-functions.md) で動くようにしたので、テストは `copy_if(…)` に替えた）。`auto it = v.begin() + 2; swap(v, w); cout << *it;` も「まだ対応していません」（本物は `3` と書く）。`swap` のあとに `begin()` から取り直したイテレーターは使える。

## テスト

- 本物と比べる：`tests/cpp-cases/45_iterators.cpp`（g++ の出力と、gdb の変数の状態の変化。イテレーターは、gdb の側もエンジンの側も「コンテナの何番目か」で比べる（`<it+2>`）。gdb の側は呼び出し元のフレームまでさかのぼってコンテナを探し、`map`・`set` は libstdc++ の木を中順にたどる）
- g++ と同じエラー：`tests/cpp-compile-errors/iter_*.cpp`（12 本。関数の引数の並び（`no matching function for call to 'advance(std::vector<int>::iterator, int)'`）では、名前で書いた型を typedef の名前で書く）
- まだ対応していないもの：`tests/unsupported/iter_rbegin.cpp`・`iter_insert_range.cpp`・`algo_find_if.cpp`（ADR-045 で `algo_copy_if.cpp` に替えた）・`algo_max_cmp.cpp`
- 未定義動作：`tests/ub.test.js` の「ADR-038」の 21 個
- インタープリター単体：`tests/library.test.js` の「ADR-038」（`repr`・`typeName`・`toJSON`）
- 例 1〜4：`tests/adr-examples.test.js`（例 1〜3 は直す前のコードで失敗することを確かめた。例 4 は残す「まだ」なので前から通る）
- 動くようになったので外したもの：`tests/unsupported/` の adapter_range_other・adapter_set_begin・adapter_set_find。ADR-030 例 1・例 2、ADR-034 例 5、`tests/cpp.test.js` の「まだ対応していない」の例を、まだ動かないものに差し替えた

## 作業で見つけて直したこと

- `std::find_if` のように `std::` を付けて本物にある関数を呼ぶと、「`std` のメンバーでない」と言っていた（`std::` を付けなければ「まだ対応していません」）。付けても「まだ対応していません」と言うようにした（ADR-030 例 1 のテストに足した）
- `std::string` の記録の写しが、写しの対応表に入っていなかった（`set<string>` のイテレーターの要素が、記録の中で別のものになり「消した要素」に見えた）。対応表に入れた
- インタープリター単体の値の JSON（ADR-028）の `iterator` は、エンジンがもう作らない古い形を書いていた。新しいイテレーターを、指すコンテナ（`target`）と位置（`index`）で書くようにした（docs/library.md）
- `&v[1]` のような、`vector` の要素を指すポインタは、メモリのビューで `vector` の箱全体でなく、その要素へ矢印を引くようにした（配列と同じ。イテレーターの矢印と同じ所を指す）
