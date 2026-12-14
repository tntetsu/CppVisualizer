# ADR-047: デストラクタを書いたクラスを vector・deque に入れたとき、要素のデストラクタを本物と同じ時点・同じ順に呼ぶ

- ステータス: 採用（2026-12-14、田中さん「要素のデストラクタが呼ばれない抜けをなおしてください」）
- 日付: 2026-12-14
- 元: ADR-046 の決定 11（スマートポインタを作る途中で気づいた前からの違い）

## 背景

デストラクタを書いたクラスを `vector` に入れると、エンジンは要素のデストラクタを 1 回も呼んでいなかった。g++ は `pop_back`・`clear`・スコープの終わりなどで要素を壊し、そのたびにデストラクタが動く（`cout` に書くなら出力が変わる）。次のプログラムは、g++ は `free 1` を 3 回・`free 2` を 2 回書くが、エンジンは 1 回ずつだった。

```cpp
vector<Item> v;
v.push_back(Item(1));
v.push_back(Item(2));   // 領域を取り直すので、古い Item(1) を壊す
v.pop_back();           // Item(2) を壊す
// main の終わりに Item(1) を壊す
```

調べると、同じ根の抜けがほかにもあった：`vector<C> v(3)`・`v.resize(5)` で引数のないコンストラクタを呼ばない（要素は 0 のまま）、値で受け取る範囲 `for`（`for (C x : v)`）の変数を回ごとに壊さない（配列でも）。

libstdc++（g++ 13）の手順を読み、g++ で確かめた。要点：

- 要素を壊す順は前から（`_Destroy`）。`vector` を領域ごと捨てるときも前から
- 領域を取り直す（`push_back`・`emplace_back`・`insert`・`resize`・`reserve` で容量を超える）と、新しい要素を作ってから、古い要素を前から壊す。デストラクタを書いたクラスには暗黙のムーブがないので、古い要素は写され、元の値のまま壊される（`free 1` が出る）
- `erase` は、後ろの要素を代入で前へ詰めてから、余った最後の要素を壊す。壊れるのは消した要素の値ではなく、元の最後の要素の値（`{1, 2, 3}` の `erase(begin())` は `free 3`）
- 途中への `insert(it, x)`（`x` が変数）・`insert(it, n, x)`・`resize(n, x)` は、容量に収まるとき、ライブラリが `x` の一時的な写しを作って壊す（`free x` が 1 回多い）
- `deque` は領域を取り直さない。`erase` は前と後ろの近い側を詰め、詰めた側の端の要素を壊す。途中への `insert` は一時的な写しを作って壊す。`queue`・`stack` は中が `deque`
- `v = w`（写す代入）は、`w` の要素の数が容量を超えれば前の要素をすべて、そうでなければ余った後ろの要素を壊す。`v = move(w)`・`v = f()` は前の要素をすべて壊す

## 決定

1. **要素を壊す時点と順は libstdc++ と同じ**：`pop_back`・`pop_front`・`clear`・`erase`・`resize`（減らす）・スコープの終わり（前から）・領域の取り直し（`reserve` も）・`insert`・`resize(n, x)` の一時的な写し・`deque` の `erase` の端・代入・`queue`・`stack` の `pop`。`vector` の中の `vector`（`vector<vector<C>>`）、`vector<C>` のフィールドを持つクラス、値で受け取る `vector<C>` の引数（関数の終わり）、関数が返して使い捨てた `vector<C>`（文の終わり）、グローバルの `vector<C>`（`main` のあと）も同じ。`return r;` でローカルの `vector` をそのまま返すときは壊さない（NRVO）
2. **移したあとの値**：暗黙のムーブのあるクラス（デストラクタ・写すコンストラクタ・`operator=` を書いていないクラス）の要素を移すと、`vector`・`string`・スマートポインタのフィールドは空になる。壊すときは、その空になった値を壊す（何も出ない）。暗黙のムーブのないクラスは写すので、元の値のまま壊す
3. **作る**：`vector<C> v(n)`・`v.resize(n)` は、要素ごとに引数のないコンストラクタを呼ぶ（引数のないコンストラクタがなければ g++ と同じ `no matching function for call to 'C::C()'`）。コンストラクタを書いていないクラスは、メンバーの初期値で作る
4. **範囲 for**：`for (C x : v)` の `x` は回の終わり（`break` で抜けるときも）に壊す
5. **ステップ実行**：ライブラリの中から呼ぶデストラクタ・コンストラクタ（取り直しで古い要素を壊す・`emplace_back` で作る・`vector<C> v(n)` で作る）にも入れる（スマートポインタと同じ印を付ける。gdb はそこで止まらないので比べない）
6. **広げないもの**（「まだ対応していません」）：デストラクタを呼ぶ値を `map`・`unordered_map` の値にすること（`set`・`priority_queue`・`map` のキーは前から「まだ」）。木の中の要素を壊す順を、本物どおりに見せる仕組みがまだない
7. **気づいている残り**：写す代入で詰めるとき（`erase`・`insert`）に、要素のクラスの `vector` のフィールドが余りを壊すこと（デストラクタを書いたクラスの中の `vector<D>` など）は見せない。`operator=` を書いたクラスの要素を詰めるときに `operator=` を呼ばないのは、前からの違い
8. **gdb との比較の道具**：`state-changes.js` は、ライブラリの中から呼んだ関数（site `implicit`）から戻った所では止まらない（gdb はライブラリの中へ戻る）。デストラクタを呼ぶ値の変数（`vector<C>`・`vector<C>` のフィールドを持つクラスなど）がスコープを抜けたら、ブロックの `}` で止まったとして、その前の値を記録する（ADR-046 のスマートポインタと同じ）

## 利用者に見える例（tests/adr-examples.test.js の ADR-047 例 1〜4）

例 1：次のプログラムは、g++ と同じく `make 1`・`free 1`・`make 2`・`free 1`・`free 2`・`pop`・`free 2`・`end`・`free 1` と書く（2 つ目の `push_back` で領域を取り直し、古い `Item(1)` を壊す。使い捨ての `Item(2)` は文の終わりに壊す）。

```cpp
#include <iostream>
#include <vector>
using namespace std;
struct Item {
    int id;
    Item(int i) : id(i) { cout << "make " << id << endl; }
    ~Item() { cout << "free " << id << endl; }
};
int main() {
    vector<Item> v;
    v.push_back(Item(1));
    v.push_back(Item(2));
    cout << "pop" << endl;
    v.pop_back();
    cout << "end" << endl;
    return 0;
}
```

例 2：`vector<Item> v(2);`（`Item() : id(0)` が `make 0` と書く）は `make 0` を 2 回書き、`v.resize(3);` はもう 1 回書く。

例 3：`for (Item x : v)` は、回ごとに `free` を書く（`break` で抜けるときも）。

例 4：`map<int, Item> m;` は「まだ対応していません」。

## テスト

- `tests/cpp-cases/57_vector_destructors.cpp`：出力と gdb の変数の状態の列を本物と比べる
- `tests/unsupported/dtor_map_value.cpp`：決定 6
- ADR-047 例 1〜4（直す前のエンジンで落ちることを確かめた）
- わざと壊す確認（mutation）：決定 1〜4 の通り
