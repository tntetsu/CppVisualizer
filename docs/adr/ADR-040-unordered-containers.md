# ADR-040: unordered_map・unordered_set を、並びとバケツの数まで本物と同じに動かす

- ステータス: 採用（2026-12-14、田中さん「XR-049 の残りに進んでください」。残りのうち、田中さんが「unordered_map・unordered_set から」を選んだ）
- 日付: 2026-12-14
- 元: 台帳 XR-049（キュー・スタック・優先度つきキュー・集合・順序つきの対応表を各言語でそろえる。項目は done。残りとして ADR-034 に「まだ」と書いた `deque`・`multiset`・`unordered_set`・`unordered_map`・`map` の構造体のキーのうちの 2 つ）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

`unordered_map`（単語を数える・値から位置を引く）と `unordered_set`（重複の除去・見たかどうか）は、開発ではいちばんよく使う入れ物の 1 つで、アルゴリズムの授業でも使う。エンジンは `#include <unordered_map>` で「ヘッダー <unordered_map> はまだ対応していません」と言っていた。

`unordered_map` を範囲 for で回す順は、小さい順でも入れた順でもない。本物（libstdc++）のハッシュ表の中のつながりの順で、ハッシュの値とバケツの数で決まる。順が本物と違うと、出力が g++ と違い、比べるテストもできない。

## 決定

1. **並び（範囲 for・イテレーターで回す順）とバケツの数を、libstdc++（GCC 13）と同じにする**（`src/engine/hashtable.js`）
   - ハッシュ：整数・文字・`bool` は値そのもの（`size_t` にした値。負の数は 2^64 から引いた値）。`string`・`float`・`double` は libstdc++ の `_Hash_bytes`（64 ビットの MurmurHash2。種は `0xc70f6907`）。`0.0` と `-0.0` は同じ
   - バケツの番号は「ハッシュ % バケツの数」。バケツの数は、はじめ 1、最初に入れるとき 13、要素の数がバケツの数を超えると 2 倍以上の素数（本物の素数の表）に増やす（`_Prime_rehash_policy`。最大の負荷率は 1.0）
   - 入れる位置：そのバケツに要素があれば、そのバケツの先頭の要素の前。空のバケツなら、つながりの先頭（`_M_insert_bucket_begin`）。バケツを増やすときは、前の順に、同じやり方で入れ直す（`_M_rehash_aux`）。消すときは、つながりから外すだけ
   - 写す（`unordered_set<int> t = s;`・`t = s;`）ときは、バケツの数も元と同じにする。`s = { … }` は本物の `operator=(initializer_list)` と同じく、中身を空にし、`{ }` の要素の数に足りないバケツの数なら増やして（減らさない）、1 つずつ入れる
2. **値の持ち方と見せ方は、map・set と同じ**（型に `unordered` の印を付ける。`unordered_map` は map の種類、`unordered_set` は set の種類）。画面の箱・矢印・構造化束縛・写し・引数に渡すことは、map・set の仕組みのまま。要素は本物のつながりの順に並べる（バケツの区切りは見せない）。型の欄は `unordered_map<string, int>`・`unordered_set<int>`。大きさは libstdc++ と同じ 56 バイト
3. **使えるもの**：map・set と同じメソッド（`m[k]`・`at`・`count`・`find`・`erase(キー)`・`erase(it)`・`size`・`empty`・`clear`・`begin`・`end`・`cbegin`・`cend`、`insert`・`emplace`（set））に加えて、バケツの `bucket_count`・`load_factor`・`reserve`・`rehash`。作り方は空・写す・`{ … }`・`(v.begin(), v.end())`（set）。キーにできるのは、`std::hash` のある数・文字・`bool`・`string`
4. **イテレーターは前にしか進めない**（forward iterator）。`--it`・`it--`・`it + 1`・`it1 < it2` は g++ と同じ誤り。`prev(it)`・`advance(it, -1)` は、g++ は通すが本物では結果が決まらないので、未定義動作として止める（`-D_GLIBCXX_DEBUG` は `Assertion '__n >= 0' failed.`）
5. **使えなくなったイテレーターを止める**（ADR-038 と同じ。`-D_GLIBCXX_DEBUG` と同じ文面）：要素を入れてバケツが増えた（再ハッシュ）・`reserve`・`rehash` でバケツの数が変わったあとは、その前に取ったイテレーターはすべて使えない（`attempt to dereference a singular iterator.`）。日本語の説明には「再ハッシュで並びを入れ直した」ことを書く。消した要素のイテレーター・`end()` の参照・別々のコンテナのイテレーターの比べ方は map・set と同じ
6. **本物にないものは g++ と同じ誤り**：`m.lower_bound(k)`・`upper_bound`（並んでいない。`'class std::unordered_map<…>' has no member named 'lower_bound'`）、`pair` や構造体のキー（`std::hash` がない。中身のない宣言 `unordered_set<pair<int, int>> s;` は g++ と同じ `use of deleted function 'std::unordered_set<…>::unordered_set() [with …]'`。ほかの作り方は文面をまねないので「まだ対応していません」）、`contains`（C++20 のもので、`-std=c++17` にはない）
7. **広げないもの**（「まだ対応していません」）：3 つ目の型引数（自分で書いたハッシュの型・等しさの型）、`unordered_map` の `insert`・`emplace`・`try_emplace`（`map` と同じ。`m[k] = v` を使う）、`bucket`・`bucket_size`・`max_load_factor`・`hash_function`、`swap`・`equal_range`・`extract`・`merge`、`unordered_multimap`・`unordered_multiset`

## 利用者に見える例（tests/adr-examples.test.js の ADR-040 例 1〜4）

例 1：次のプログラムは、g++ と同じく `cherry 1`・`banana 2`・`apple 3`・`1 3 31 18 5` の順に書く（小さい順でも入れた順でもない）。

```cpp
#include <iostream>
#include <string>
#include <unordered_map>
#include <unordered_set>
using namespace std;
int main() {
    unordered_map<string, int> count;
    string words[] = {"apple", "banana", "apple", "cherry", "banana", "apple"};
    for (const string &w : words) {
        count[w]++;
    }
    for (const auto &[w, n] : count) {
        cout << w << " " << n << endl;
    }
    unordered_set<int> seen;
    int xs[] = {5, 3, 18, 5, 1, 31, 3};
    for (int x : xs) {
        seen.insert(x);
    }
    for (int x : seen) {
        cout << x << " ";
    }
    cout << endl;
    return 0;
}
```

例 2：空の `unordered_set<int>` の `bucket_count()` は 1、1 つ入れると 13、14 個で 29、`reserve(100)` で 103。そのあと `s = {5, 3};` としても 103 のまま（g++ と同じ `1 13 29 103 103 2`）。

例 3：例 1 の変数のビューの型の欄は `unordered_map<string, int>`・`unordered_set<int>`。`auto it = s.find(2);` のあと 20 個入れてから `*it` を使うと、「要素を入れたときにバケツの数が増えて、並びを入れ直した（再ハッシュ）ので、その前に取ったイテレーターは使えません」と説明して止まる（英語は `attempt to dereference a singular iterator.`）。

例 4：`m.lower_bound("a")`・`unordered_set<int>` のイテレーターの `--it`・`unordered_set<pair<int, int>> s;` は、g++ と同じ文面の誤り。

## テスト

- 本物と比べる：`tests/hashtable.test.js`（乱数で作った操作 insert・erase・reserve・rehash・clear・写し・`{ }` の代入の列 150 本を、本物とまねたものの両方で行い、操作のたびにバケツの数と並びを比べる。キーは負の数・大きな数を含む `long long`・`string`・`double`。`std::hash` の値も比べる）、`tests/cpp-cases/48_unordered.cpp`・`49_unordered_assign.cpp`（g++ の出力と、gdb の変数の状態の変化。swap・`bool` のキー・`emplace`・`{ }` の代入も。gdb は libstdc++ の表示の仕組みで並びを読み、イテレーターは要素のつながりをたどって何番目かを求める。`end()` はどのコンテナのものか見分けられないので、両方とも `<it+end>` と書く）
- g++ と同じエラー：`tests/cpp-compile-errors/unordered_*.cpp`（12 本）と、見つけて直した `map_range_pair.cpp`
- 未定義動作：`tests/ub.test.js` の ADR-040 の 6 つ（再ハッシュ・`reserve` のあとのイテレーター、消した要素、`end()` の `->`、別々のコンテナ、`prev`）
- まだ対応していないもの：`tests/unsupported/unordered_custom_hash.cpp`・`unordered_insert.cpp`・`unordered_bucket.cpp`
- 例 1〜4：`tests/adr-examples.test.js`（4 つとも、直す前のコードで失敗することを確かめた）

## 作業で見つけて直したこと

- `map` の要素を合わない型で受ける（`for (int x : m)`）とき、g++ は要素の型を `'std::pair<const int, int>'`（キーが const）と書くが、エンジンは `'std::pair<int, int>'` と書いていた。map・unordered_map の要素の pair は const を付けて書く（`tests/cpp-compile-errors/map_range_pair.cpp`。直す前で失敗することを確かめた）

## 気づいているが、この ADR では扱わないこと

- `size_t` を型の名前として書けない（C でも C++ でも「two or more data types in declaration specifiers」で止まる）。`for (size_t i = 0; i < v.size(); i++)` はよく使う書き方なので、別に扱う
