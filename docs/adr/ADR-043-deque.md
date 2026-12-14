# ADR-043: deque を、先頭に足しても参照が同じ要素を指す形で動かす

- ステータス: 採用（2026-12-14、田中さん「お願いします」（XR-049 の残りを比較表の順に続ける）。`multiset`（ADR-042）の次）
- 日付: 2026-12-14
- 元: 台帳 XR-049（項目は done。ADR-034 で「まだ」とした `deque`・`multiset`・`map` の構造体のキーのうちの 1 つ）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

`deque` は、先頭にも後ろにも速く足せる・消せる並び。0-1 BFS（重さ 0 の辺は先頭へ、1 の辺は後ろへ）・スライド窓の最大値・両端から取り出すシミュレーションでよく使う。`queue`・`stack` の中の入れ物も、本物では `deque`。エンジンは「ヘッダー <deque> はまだ対応していません」と言っていた。

`deque` の使い方は `vector` とほとんど同じ（`[ ]`・`at`・範囲 for・ランダムアクセスのイテレーター・`sort`）。違うのは次の 3 つ。

- `push_front`・`pop_front`・`emplace_front` がある。`reserve`・`capacity`・`data` はない
- **要素を足しても、ほかの要素は動かない**。`int &r = d[0]; d.push_front(5);` のあとも `r` は同じ要素（いまの `d[1]`）を指す（本物で決まった振る舞い）。イテレーターは、要素を足すとすべて使えなくなる
- 先頭・後ろの要素を消すと、消した要素のイテレーター・参照だけが使えなくなる

エンジンの要素を指すポインタは「並びの箱と、先頭からの位置」なので、そのままでは `push_front` のあとに 1 つずれた要素を指してしまう。

## 決定

1. **型は `vector` と同じ種類に `deque` の印を付ける**（`deque<int>`）。値の持ち方・画面の箱・写し・`[ ]`・範囲 for・イテレーター・`sort` などは `vector` の仕組みのまま。型の欄は `deque<int>`。`deque` と `vector` は別の型（`vector<int> v = d;` は g++ と同じ誤り）。大きさは libstdc++ と同じ 80 バイト
2. **要素の位置は「先頭の動かない番号」から数える**：`deque` ごとに先頭の要素の番号（`lo`。はじめは 0）を持ち、`push_front` で 1 つ減らし、`pop_front` で 1 つ増やす。要素を指すポインタ・参照・イテレーターの位置はこの番号で持つので、先頭に足しても同じ要素を指したまま。画面の矢印・`&d[1]` の書き方・イテレーターの番号は、いまの並びの番号に直して見せる。途中に入れる・途中を消すときは、libstdc++ と同じく、前にある要素の少ない側を動かす（`_M_insert_aux`・`_M_erase` と同じ決め方。先頭の側を動かすと `lo` も動く）
3. **使えなくなるイテレーターは、`-D_GLIBCXX_DEBUG` のライブラリと同じ所で止める**：要素を足す（`push_front`・`push_back`・`insert`・`resize` で増やす）・`clear`・代入はすべて、`pop_front`・`erase(begin())` は消した要素だけ、`pop_back`・`resize` で減らす・最後の要素の `erase` は消した要素と `end()`（`pop_back` の `end()` は、デバッグ版のライブラリは止めないが、規格では使えなくなるので止める）、途中の `erase` はすべて。消した要素を指す参照・ポインタを使うと、範囲の外として止める
4. **使えるもの**：`push_back`・`push_front`・`emplace_back`・`emplace_front`・`pop_back`・`pop_front`・`front`・`back`・`[ ]`・`at`（範囲の外は g++ と同じ `deque::_M_range_check` の例外）・`size`・`empty`・`clear`・`resize`・`begin`／`end`・`cbegin`／`cend`・`insert(it, x)`・`insert(it, n, x)`・`erase(it)`・`erase(first, last)`・範囲 for・`sort`・`reverse` などのアルゴリズム。作り方は `vector` と同じ（空・`{ … }`・`(n)`・`(n, x)`・写す）に加えて、イテレーターの範囲 `(first, last)`
5. **イテレーターの範囲から作る**：`vector<int> w(v.begin(), v.end())`・`deque<int> d(v.begin(), v.end())`（同じ要素の型の `vector`・`deque` の範囲）。`vector` も前は誤った誤り（`no matching function for call to 'std::vector<int>::vector(…)'`）だったので、一緒に直した。`set` などのイテレーターの範囲からは「まだ」
6. **書き方の誤りは g++ と同じ文面で止める**：`v.push_front(1)`（`vector` にはない）・`d.capacity()`・`d.reserve(3)`・`d.data()`・const の `deque` への `push_front`・`deque` から `vector` への変換・イテレーターを `int` に変換する（`std::deque<int>::iterator` {aka `std::_Deque_base<int, std::allocator<int> >::iterator`}）・`const_iterator` の要素への代入（`std::_Deque_iterator<int, const int&, const int*>`）
7. **広げないもの**（「まだ対応していません」）：`shrink_to_fit`・`assign`・`emplace(it, …)`・`rbegin`（`vector` と同じ）、`queue<int, deque<int>>` などの 2 つ目の型引数
8. **作業の途中で見つけて直したもの**：`v == w`（同じ型の `vector`・`deque` の比べる演算）が「invalid operands to binary ==」という誤った誤りだった。「まだ対応していません」にした
9. **気づいている違い**：途中に入れる・途中を消すと、本物では前に取った参照もすべて使えなくなる（未定義動作）が、エンジンは参照を止めず、同じ番号の場所の要素を読む（イテレーターは止める）。`pop_back` のあとに `push_back` したときの、消した要素への参照も同じ

## 利用者に見える例（tests/adr-examples.test.js の ADR-043 例 1〜3）

例 1：次のプログラムは、g++ と同じく `5 11 21 30 `・`11 3` と書く（`push_front`・`push_back` の前に取った参照 `last` とポインタ `p` は、同じ要素を指したまま）。

```cpp
#include <iostream>
#include <deque>
using namespace std;
int main() {
    deque<int> d = {10, 20};
    int &last = d.back();
    int *p = &d[0];
    d.push_front(5);
    d.push_back(30);
    last += 1;
    *p += 1;
    for (int x : d) cout << x << " ";
    cout << endl;
    d.pop_front();
    cout << d.front() << " " << d.size() << endl;
    return 0;
}
```

例 2：変数のビューの型は `deque<int>`。`d.push_front(5);` の前はポインタ `p` の矢印が `d` の 0 番のマスを指し、後は 1 番のマス（同じ要素の 10）を指す。`p` の値は `&d[1]` と書く。

例 3：`push_back` したあとに前のイテレーターを使う・`pop_front` で消した要素を指す参照を使うと、理由を説明して止める。`vector` の `push_front` は g++ と同じ誤り（`'class std::vector<int>' has no member named 'push_front'`）。

## テスト

- `tests/cpp-cases/52_deque.cpp`：出力と gdb の変数の状態の列（イテレーターの位置も）を本物と比べる。gdb の道具は `std::deque` を libstdc++ の表示の仕組みで読み、イテレーターの位置は libstdc++ の `_Deque_iterator` の引き算と同じ式で求める
- `tests/cpp-compile-errors/deque_*.cpp`・`vector_push_front.cpp`（6 本）：g++ と行・文面を比べる
- `tests/ub.test.js`：使えなくなったイテレーター（`push_back`・`push_front`・途中の `insert`・`pop_front`・`pop_back` の `end()`）、消した要素を指す参照、空の `pop_front`。`pop_front`・`erase(begin())` のあとのほかのイテレーターと、足したあとの参照・ポインタは使えること（g++ の `-D_GLIBCXX_DEBUG` でも同じ結果）
- `tests/unsupported/`：`deque_shrink_to_fit.cpp`・`vector_from_set_range.cpp`・`vector_equal.cpp`
- わざと壊す確認（mutation）：先頭の動かない番号を動かさない・引かない、イテレーターを止める範囲を変える、途中の `insert`・`erase` で動かす側を変える など 12 通り

## 結果

- C++ の並びは `vector`・`deque`・`queue`・`stack`・`priority_queue` が使える。残る XR-049 の C++ の分は `map` の構造体のキー
