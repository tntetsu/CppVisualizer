# ADR-046: スマートポインタ（unique_ptr・shared_ptr・weak_ptr）と std::move を、持ち主の印を付けたふつうのポインタとして動かす

- ステータス: 採用（2026-12-14、田中さん「おねがいします」。機能の比較表の C++ の ✗ のうち、スレッド（XR-053）の前に置いたもの）
- 日付: 2026-12-14
- 元: agentic-coding-notes の docs/feature-parity.md（「スマートポインター」の C++ が ✗ `unique_ptr`・`shared_ptr`）。台帳 XR-053 の「C++ は表の順で `<numeric>`・`<functional>`・スマートポインタの後」。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

C++ の開発では、`new`・`delete` を直接書かず、`unique_ptr`・`shared_ptr` に持たせるのがふつうである（連結リスト・木の子、基底クラスのポインタの `vector`、共有するデータ）。エンジンは `<memory>` を「まだ」と言い、`std::move` も「まだ」だった。`unique_ptr` は `move` がないと関数にも `vector` にも渡せない。

教材としては、「誰が解放するか（持ち主）」と「いつ解放されるか（スコープの終わり・代入・`reset`・最後の `shared_ptr` が消えたとき）」がメモリのビューで見えることが大事である。Rust 版の `Box`・`Rc` も同じ考えで見せている（RsVisualizer の ADR-018・ADR-021）。

g++ 13・gdb で確かめたこと：gdb は `p = std::unique_ptr<int> = {get() = 0x…}`、`s = std::shared_ptr<Node> (use count 2, weak count 1) = {get() = 0x…}` と、指す先のアドレス（と持ち主の数）を出す。`vector<unique_ptr<Node>>` の要素も読める。`make_unique` が呼ぶコンストラクタ、`~unique_ptr` が呼ぶデストラクタは、ライブラリの中から呼ばれる。

## 決定

1. **使えるもの**
   - `#include <memory>`、`unique_ptr<T>`・`shared_ptr<T>`・`weak_ptr<T>`、`make_unique<T>(…)`・`make_shared<T>(…)`
   - 操作：`*p`・`p->x`・`p->f()`・`p.get()`・`p.reset()`・`p.reset(new T(…))`・`p.release()`（`unique_ptr`）・`s.use_count()`・`w.lock()`・`w.expired()`・`if (p)`・`!p`・`p == nullptr`・`p != q`・`p = nullptr`
   - 作り方：`unique_ptr<T> p(new T(…))`（直接の初期化）・`p{}`・`= nullptr`・`= make_unique<T>(…)`・`= move(q)`、`shared_ptr<T> s = t`（写す）・`= move(u)`（`unique_ptr` から）、`weak_ptr<T> w = s`
   - 使う場所：ローカル変数・グローバル変数・関数の引数（値で受け取る・参照で受け取る）・戻り値（`return p;` は移す）・クラスのフィールド（連結リストの `next`・木の `left`・`right`）・`vector<unique_ptr<T>>`・`vector<shared_ptr<T>>`（`push_back`・`emplace_back`・`[ ]`・範囲 `for`・`pop_back`・`clear`・`erase`・`resize`）、`unique_ptr<Base> b = make_unique<Derived>()`（仮想関数を呼べる）
2. **`std::move(x)`**：値で受け取る所（初期化・代入・値の引数・`push_back`・`return`）に渡すと、`x` から移す。スマートポインタは空に、`string`・`vector`・`map` は空になる（本物と同じ）。数・ポインタは写すだけ。クラスのオブジェクトの `move` は「まだ」（写すコンストラクタ・移すコンストラクタの決まりを本物どおりに見せられない）。`const` の変数の `move` は写す（`unique_ptr` なら g++ と同じ誤り）
3. **値の持ち方**：スマートポインタの値は、ふつうのポインタと同じ値（箱とずれ。空なら null）にする。持ち主かどうかは型で決め、指す箱の印（`owner`・`useCount`・`maker`）に持ち主の種類と `shared_ptr` の持ち主の数を置く。画面の部品は変えない（JSVisualizer の作業ブランチは変えない）：変数からの矢印は今のポインタの矢印、HEAP の箱の見出しは `make_unique Node`・`make_shared int [1] (use_count 2)`（言語プロファイルの `label`）。`weak_ptr` も同じ箱を指す矢印になり、持ち主が消えたあとは解放した箱（薄い箱）を指す
4. **自動の解放は本物と同じ時点・同じ順**：スコープの終わり（作った逆の順）・代入・`reset`（新しい値を入れてから前の先を手放す。libstdc++ と同じ順）・`pop_back`・`clear`・`erase`・`resize`・`vector` のスコープの終わり（前の要素から）・クラスのフィールド（デストラクタの本体のあと、宣言の逆の順）・使い捨ての `make_unique<T>(…)`（文の終わり）・値で受け取った引数（関数の終わり）。`shared_ptr` は持ち主の数を減らし、0 になったら壊す。`shared_ptr<Base>` は作った型のデストラクタを呼ぶ（本物と同じ）
5. **ステップ実行**：`make_unique`・`make_shared` が呼ぶコンストラクタ、スマートポインタが呼ぶデストラクタにも入る（ライブラリの中から呼んだ印を付ける。gdb の道具はそこで止まらないので比べない）。`return p;` は g++ と同じく `p` をそのまま返す（`p` を空に見せない）
6. **誤りは g++ と同じ文面で止める**：`unique_ptr` を写す（初期化・代入・値で渡す・`push_back`・範囲 `for` の値・`unique_ptr` のフィールドのあるクラス・`vector<unique_ptr<T>>` を写す）、ポインタを `=` で入れる、スマートポインタをポインタ・`bool` の変数に入れる、`shared_ptr` から `unique_ptr`、`unique_ptr` を写して `shared_ptr`、型の違う `make_unique`、`weak_ptr` に `*`・そのまま条件、`cout << p`、ないメソッド、`const` の `reset`・`move`。日本語の説明は、`move(p)` で移すこと・`p.get()` で取り出すこと・`p != nullptr` と書くことを示す
7. **未定義動作は止める**：空の（`move` したあとの）スマートポインタの `*`・`->`、同じポインタを 2 つのスマートポインタに持たせる（二重解放）、スマートポインタが持つ領域を `delete`、変数を指すポインタ・`new[]`・`malloc` の領域を持たせる、スマートポインタが解放したあとの `get()` の値の使用、仮想デストラクタのない基底クラスの `unique_ptr` で派生クラスを解放
8. **解放されなかった領域**：`shared_ptr` どうしが互いを指す（循環）と、本物と同じく解放されない。終わりの知らせを「`shared_ptr` どうしが互いを指していると、持ち主の数が 0 にならず解放されません（片方を `weak_ptr` にします）」にする。`release()` したまま `delete` しないと、ふつうの解放し忘れ
9. **広げないもの**（「まだ対応していません」）：`unique_ptr<T[]>`・`make_unique<T[]>`（`vector` を使う）、デリーター（2 つ目の型引数）、`swap`、`dynamic_pointer_cast` など、`map`・`set`・`queue`・`deque`・`pair` の要素のスマートポインタ、`shared_ptr` の `vector`・`shared_ptr` のフィールドのあるクラスを写す、クラスのオブジェクトの `move`、`enable_shared_from_this`
10. **あわせて直した前からの抜け**：`p->size()`（`string`・`vector`・`map` を指すポインタのメソッド）を「`->` は構造体へのポインタに付けます」と誤りにしていた →動く。`new string("ab")` を「new T(値) の値は 1 つだけ」と誤りにしていた →動く（`vector`・`map` は空か同じ型の値から）
11. **気づいている前からの違い**：デストラクタを書いたクラスを `vector` に入れると、要素のデストラクタを呼ばない（g++ は `pop_back`・スコープの終わりに呼ぶ）。`vector<unique_ptr<T>>` は決定 4 のとおり解放する。→ 同じ日に田中さんの「なおしてください」で直した（ADR-047）
12. **gdb との比較の道具**：`trace_states.py` はスマートポインタを、指す先のアドレスで `NULL`・`<ptr>` と読む。スマートポインタの変数のあるブロックは、終わりの `}` でデストラクタを呼ぶので gdb がそこで止まる。`state-changes.js` は、スマートポインタの変数がスコープを抜けたら、その前のイベントで止まったとして記録する（`t = move(…)` のあとの `t=NULL`）

## 利用者に見える例（tests/adr-examples.test.js の ADR-046 例 1〜5）

例 1：次のプログラムは、g++ と同じく `1 1`・`2`・`1`・`abc 0`・`free 2`・`free 1` と書く（`move` したあとの `a` は空。内側のブロックを出ると持ち主の数が 1 に戻る。`main` の終わりに、あとで作った `s` から解放する）。

```cpp
#include <iostream>
#include <memory>
#include <string>
using namespace std;
struct Item {
    int id;
    Item(int i) : id(i) {}
    ~Item() { cout << "free " << id << endl; }
};
int main() {
    auto a = make_unique<Item>(1);
    auto b = move(a);
    cout << (a == nullptr) << " " << b->id << endl;
    shared_ptr<Item> s = make_shared<Item>(2);
    {
        shared_ptr<Item> t = s;
        cout << s.use_count() << endl;
    }
    cout << s.use_count() << endl;
    string x = "abc";
    string y = move(x);
    cout << y << " " << x.size() << endl;
    return 0;
}
```

例 2：例 1 の 17 行目では、メモリのビューの HEAP の箱の見出しが `make_shared Item (use_count 2)` で、`s` と `t` の矢印がその箱を指す。`b` の矢印の先は `make_unique Item`。終わりには解放し忘れの知らせを出さない。

例 3：`unique_ptr<int> q = p;` は g++ と同じ `use of deleted function 'std::unique_ptr<_Tp, _Dp>::unique_ptr(const std::unique_ptr<_Tp, _Dp>&) [with _Tp = int; _Dp = std::default_delete<int>]'` で、「`move(p)` と書きます」と説明する。`unique_ptr<int> p = new int(3);` は `conversion from 'int*' to non-scalar type 'std::unique_ptr<int>' requested`。

例 4：2 つの `shared_ptr` が互いを指すと、終わりに「解放されなかった領域が 2 つあります … 片方を weak_ptr にします」と知らせる。片方を `weak_ptr` にすると、2 つとも解放され、知らせは出ない。

例 5：ブロックの中の `unique_ptr` の `get()` を外の変数に取っておき、ブロックを出たあとで読むと「unique_ptr が解放した領域を読もうとしました」で止まる。`map<int, unique_ptr<int>>`・`unique_ptr<int[]>` は「まだ対応していません」。

## テスト

- `tests/cpp-cases/55_smart_pointers.cpp`・`56_smart_tree.cpp`：出力と gdb の変数の状態の列を本物と比べる
- `tests/cpp-compile-errors/smart_*.cpp`（20 本）：g++ と行・文面を比べる
- `tests/ub.test.js`：決定 7 の 9 件
- `tests/unsupported/smart_*.cpp`（8 本）：決定 9
- ADR-046 例 1〜5（直す前のエンジンで落ちることを確かめた）
- わざと壊す確認（mutation）：持ち主の数を減らさない・増やさない、`move` で元を空にしない、同じ領域を 2 つに持たせても止めない、持っている領域の `delete` を止めない、`return p;` の先も解放する、`pop_back`・フィールド・代入・使い捨ての `make_unique`・範囲 `for` の写しで手放さない、`unique_ptr` の写しを止めない、gdb の道具でスコープを抜けた値を記録しない の 13 通り

## 結果

- 機能の比較表の「スマートポインター」の C++ は ✓（決定 9 を除く）。次はスレッド（XR-053）
