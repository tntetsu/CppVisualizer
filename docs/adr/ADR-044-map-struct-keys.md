# ADR-044: map のキーに pair と、operator< を書いた構造体を使えるようにする

- ステータス: 採用（2026-12-14、田中さん「進めてください」（XR-049 の残りを比較表の順に続ける）。`deque`（ADR-043）の次）
- 日付: 2026-12-14
- 元: 台帳 XR-049（ADR-034 で「まだ」とした `deque`・`multiset`・`map` の構造体のキーのうちの最後の 1 つ）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

`map` のキーは、数と文字列だけが使えた。開発や競技プログラミングでは、マス目の位置 `(行, 列)` や辺 `(u, v)` をキーにする `map<pair<int, int>, int>` と、`operator<` を書いた構造体をキーにする `map<Cell, int>` をよく使う。`set` は ADR-036 で構造体の要素（`operator<`）を使えるようにしていた。

キーを `m[{1, 2}]` のように `{ }` で書くことも多いが、エンジンは「添字の `{ }` はまだ」と言っていた（ADR-036 で見つけた）。`@lezer/cpp` は `[ ]` の中の `{ }` をブロックと読み、文を誤りとする。

## 決定

1. **使えるキー**：数・文字列に加えて、**`pair`**（`first`、等しければ `second` の順。`pair` の中の `pair` も）と、**`operator<` を書いた構造体**（メンバーの `const` の関数か、ふつうの関数。`set` の要素と同じに調べる）。`operator<` がなければ、g++ と同じく使う所（`m[k]`・`find` など）で `no match for 'operator<' (operand types are 'const P' and 'const P')` と止める（宣言だけなら止めない）
2. **構造体のキーは、本物の `std::map` と同じ回数・同じ順に `operator<` を呼ぶ**：`set` と同じ赤黒木を要素の並びに付け、`bits/stl_tree.h`・`stl_map.h` のとおりに比べる（`m[k]` は `lower_bound` のあともう 1 度比べ、なければ手がかりの位置に足す。`{ … }` で作るときは `end()` を手がかりに 1 つずつ入れ、同じキーは最初のものが残る。`find`・`count`・`at`・`lower_bound`・`upper_bound`・`erase(キー)`・`erase(it)`・`clear`・写す・代入）。ステップ実行で `operator<` に入る回数は本物と同じ
3. **`m[{1, 2}]`**：`[ ]` の中の `{ }` を読む。`@lezer/cpp` に渡すソースだけ `[{…}]` を同じ長さの `[(…)]` に見せかける（木からは位置だけを使い、式は元のソースから読み直す。ADR-001）。キーにできない `{ }`（`m[{1, 2, 3}]`）は g++ と同じ `no match for 'operator[]'`。`map` でない `[ ]` の中の `{ }`（`v[{1}]`）は「まだ」
4. **gdb との比較**：比べ方を `map`・`set` の中から呼んだフレームに「ライブラリの中から呼んだ」印を付ける。gdb は `operator<` から戻るとライブラリの中へ戻り、`cost[{2, 0}] = 8;` の行の途中（新しい要素の値が 0 の所）では止まらないので、比べる道具もそこを「戻った」に数えない。gdb の道具は、範囲 `for` の隠れた参照（初期化の前はでたらめな所を指す）の木をたどれないときは飛ばす
5. **広げないもの**（「まだ対応していません」）：比べ方の型を書いた `map<K, V, Cmp>`（`greater<K>` も。前は `wrong number of template arguments` という誤った誤りだった）、`map` でない `[ ]` の中の `{ }`、`vector`・`set` などのキー、`unordered_map` の `pair` のキー（本物にも `std::hash` がない。ADR-040 のとおり g++ と同じ誤り）
6. **気づいている違い**：`operator<` に渡すキーは、ライブラリの中の一時的な値の箱に入れて渡すので、その中の値を入れていないメンバーを読んだときの説明は `[0].y` のような名前になる（`set` も前から同じ）→ 下の追記（2026-12-14）で直した

## 利用者に見える例（tests/adr-examples.test.js の ADR-044 例 1〜3）

例 1：次のプログラムは、g++ と同じく `02=3 10=4 11=15 `・`19a 23b 1` と書く（構造体のキーは `operator<` の順、`pair` のキーは `first`、等しければ `second` の順に並ぶ）。

```cpp
#include <iostream>
#include <map>
using namespace std;
struct Cell {
    int r;
    int c;
    bool operator<(const Cell &o) const {
        if (r != o.r) return r < o.r;
        return c < o.c;
    }
};
int main() {
    map<Cell, int> cost;
    cost[{1, 1}] = 5;
    cost[{0, 2}] = 3;
    cost[{1, 0}] = 4;
    cost[{1, 1}] += 10;
    map<pair<int, int>, string> name;
    name[{2, 3}] = "b";
    name[make_pair(1, 9)] = "a";
    for (auto &[k, v] : cost) cout << k.r << k.c << "=" << v << " ";
    cout << endl;
    for (auto &[k, v] : name) cout << k.first << k.second << v << " ";
    cout << cost.count({0, 2}) << endl;
    return 0;
}
```

例 2：ステップ実行で、`cost[{1, 1}] = 5;`（空の `map` に足す）では `Cell::operator<` に入らない。`cost[{0, 2}] = 3;` からは 3 回、`cost[{1, 0}] = 4;` からは 6 回、`cost[{1, 1}] += 10;` からは 3 回、`cost.count({0, 2})` からは 3 回入る（本物の `std::map` と同じ回数）。変数のビューの型の欄は `map<Cell, int>`・`map<pair<int, int>, string>`。

例 3：`operator<` のない構造体をキーにして `m[{1}] = 2;` と書くと、g++ と同じ `no match for 'operator<' (operand types are 'const P' and 'const P')`。`map<pair<int, int>, int>` に `m[{1, 2, 3}]` と書くと `no match for 'operator[]'`。`map<int, int, greater<int>>` は「map の 3 つ目の型引数（比べ方の型） はまだ対応していません」。

## テスト

- `tests/cpp-cases/53_map_keys.cpp`：出力と gdb の変数の状態の列（`operator<` の呼び出しと、イテレーターの位置も）を本物と比べる
- `tests/cpp-compile-errors/map_key_no_less.cpp`・`map_key_no_less_find.cpp`・`map_brace_key_count.cpp`：g++ と行・文面を比べる
- `tests/ub.test.js`：比べ方の中で値を入れていないメンバーを読む、構造体のキーの `find` が見つけなかったときの `end()` の `->`、`erase(キー)` で消した `pair` のキーの要素のイテレーター
- `tests/unsupported/`：`map_cmp_type.cpp`、`subscript_brace.cpp`（`map` でない `[ ]` の `{ }` に書き換えた）
- わざと壊す確認（mutation）：`pair` を `first` だけで比べる、`m[k]` のもう 1 度の比べを省く、`end()` の近道を省く、同じキーを 2 つ入れる、`erase(it)` で木から外さない、写すときに木の形を写さない、`find` が `end()` を返さない、比べ方のフレームの印を付けない、`map<K, V, Cmp>` を「まだ」と言わない の 9 通り

## 結果

- `map` のキーに `pair` と、`operator<` を書いた構造体が使える。XR-049 の C++ の分（`deque`・`multiset`・`map` の構造体のキー）はすべて済んだ

## 追記：比べ方の中の未初期化の説明の名前（2026-12-14。田中さん「ずれも直します」）

決定 6 の `[0].y` を直した。

- 入れようとしている側（`s.insert(b)`・`m[b]`・`s.count(b)` などの引数）は、引数の変数の名前を説明に使う：`値を入れていない変数 b.y を読みました`（英語は `use of uninitialized value 'b.y'`）。本物でも、比べ方の参照の引数は `b` そのものを指す。名前で書いていない引数（`s.insert(K{1})` など）は、これまでどおり名前なし
- 入っている要素の側は、コンテナの名前を前に付ける：`m[0].first.y`・`s[0].y`（`vector` の `v[0].y` と同じ形。番号は並びの位置）
- 例とテスト：`tests/adr-examples.test.js` の「ADR-044 例 4（追記）」（直す前のコードで落ちることを確かめた）、わざと壊す確認（mutation）2 通り
