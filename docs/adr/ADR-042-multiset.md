# ADR-042: multiset を、同じ値の並びとイテレーターまで本物と同じに動かす

- ステータス: 採用（2026-12-14、田中さん「XR-049 の残りに進んでください」。残りの順は、田中さんが 2026-12-13 に決めた「比較表の順番どおり」で、集合の行の `multiset` が先）
- 日付: 2026-12-14
- 元: 台帳 XR-049（項目は done。ADR-034 で「まだ」とした `deque`・`multiset`・`map` の構造体のキーのうちの 1 つ）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

`multiset` は、同じ値を何度でも入れられる、並んだ集合。点数の分布・スライド窓の中央値・「いちばん小さいものを 1 つ取り出す」（`ms.erase(ms.begin())`）・「この値を 1 つだけ消す」（`ms.erase(ms.find(x))`）でよく使う。エンジンは「テンプレート multiset<…>」を「まだ対応していません」と言っていた。

`set` は本物（libstdc++）と同じ赤黒木で動いている（ADR-036）。`multiset` も同じ木で、違うのは同じ値を入れる位置と、`erase(x)`・`count(x)` が同じ値をすべて扱うことだけ。

## 決定

1. **型は `set` と同じ種類に `multi` の印を付ける**（`multiset<int>`・`multiset<int, greater<int>>`・比べ方の型・`operator<` の構造体・`decltype(cmp)`）。値の持ち方・画面の箱・写し・引数に渡すことは `set` の仕組みのまま。型の欄は `multiset<int>`。`set` と `multiset` は別の型（`set<int> s = ms;` は g++ と同じ誤り）
2. **同じ値を入れる位置は libstdc++ と同じ**：同じ値の後ろ（`_M_insert_equal`。木を下りるとき、同じ値なら右へ進む）。`{ … }` と範囲から作るときは、端（`end()`）を手がかりにする（`_M_get_insert_hint_equal_pos`）。自分で書いた比べ方は、本物と同じ回数・同じ順に呼ぶ
3. **メソッド**：`insert`（入れた要素のイテレーターを返す。`set` の `insert` の戻り値は「まだ」のまま）・`erase(x)`（同じ値をすべて消し、消した数を返す。本物と同じく `equal_range` で探す）・`erase(it)`（1 つだけ）・`count(x)`（同じ値の数）・`find`（同じ値のうち最初）・`lower_bound`・`upper_bound`・`begin`・`end`・`size`・`empty`・`clear`・`emplace`。本物にないもの（`top`・`push` など）は g++ と同じ誤り
4. **イテレーターは、同じ値の要素を見分ける**：`map`・`set` のイテレーターは指す要素を「要素そのもの」で探していた（`set` の値は同じものが 2 つない）。`multiset<int>` では同じ値が並ぶので、要素ごとの印の並び（`__ids`）を持たせ、イテレーターは印で要素を見分ける（自分で書いた比べ方なら、木の節が印を持つ）。要素を入れる・消す所では印も一緒に入れる・消す。これで、`erase(it)` で消した要素のイテレーターだけが使えなくなり、同じ値のほかの要素のイテレーターは使えるまま（本物と同じ）。印は記録の写しにも写す（共通コアの写しの共有（ADR-018）が見るように、`__c` と同じく数え上げに出る形にする）
5. **広げないもの**（「まだ対応していません」）：`equal_range`・`rbegin`（`set` と同じ）、`unordered_multiset`・`multimap`
6. **作業の途中で見つけて直したもの**：`auto r = s.insert(x);`（`set`）が「incompatible types when initializing type 'void' from type 'void'」という誤った誤りだった。`s.insert(x).second` と同じ「`set` の insert の戻り値はまだ」にした

## 利用者に見える例（tests/adr-examples.test.js の ADR-042 例 1〜3）

例 1：次のプログラムは、g++ と同じく `7 3 3`・`85 4 3`・`70 2`・`4 3`・`85 85 92 ` と書く（同じ値も並び、`erase(it)` は 1 つだけ、`erase(70)` はすべて消す）。

```cpp
#include <iostream>
#include <set>
#include <iterator>
using namespace std;
int main() {
    multiset<int> scores = {70, 85, 70, 92, 85, 70};
    scores.insert(85);
    cout << scores.size() << " " << scores.count(70) << " " << scores.count(85) << endl;
    auto it = scores.find(85);
    auto jt = scores.insert(70);
    cout << *it << " " << distance(scores.begin(), it) << " " << distance(scores.begin(), jt) << endl;
    cout << *jt << " ";
    scores.erase(it);
    cout << scores.count(85) << endl;
    size_t removed = scores.erase(70);
    cout << removed << " " << scores.size() << endl;
    for (int x : scores) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
```

例 2：変数のビューの型は `multiset<int>`。`erase(it)` で消した要素のイテレーターを使うと、理由を説明して止める（`attempt to dereference a singular iterator.`）。同じ値のほかの要素を指すイテレーターは使えるまま。

例 3：`operator<` の構造体の `multiset` は、比べ方で同じ（`prio` が同じ）要素を入れた順に並べる（g++ と同じく `1read 1plan 2write 2test`）。

## テスト

- `tests/cpp-cases/51_multiset.cpp`：出力と gdb の変数の状態の列（イテレーターの位置も）を本物と比べる。gdb の道具は `std::multiset` を `set` と同じに読む
- `tests/cpp-compile-errors/multiset_*.cpp`（4 本）：g++ と行・文面を比べる
- `tests/ub.test.js`：消した要素のイテレーター・同じ値のほかの要素のイテレーターは使えること
- わざと壊す確認（mutation）：同じ値を前に入れる・`erase(x)` で 1 つだけ消す・`count` を 0 か 1 にする・印を直さない など

## 結果

- C++ の集合は `set`・`multiset`・`unordered_set` が使える。残る XR-049 の C++ の分は `deque` と `map` の構造体のキー
