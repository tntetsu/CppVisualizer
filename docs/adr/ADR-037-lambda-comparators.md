# ADR-037: priority_queue・set のラムダ式の比べ方（decltype(cmp)）を動かす

- ステータス: 採用（2026-12-13、田中さん「ラムダ式の比べ方から進めてください」）
- 日付: 2026-12-13
- 元: ADR-036 の決定 5 で残した「ラムダ式の比べ方（`decltype(cmp)`）」（台帳 XR-049）。田中さんの方針（2026-12-12、ユーザーの CLAUDE.md）：開発でよく（ときどき）使うものも扱う側に数える

## 背景

ADR-036 で、`priority_queue`・`set` に `operator<` を書いた構造体と、`operator()` を書いた比べ方の型が使えるようになった。開発（と競技プログラミング）では、比べ方をラムダ式で書いて `decltype` で型を渡す書き方もよく使う。とくに、ダイクストラ法で外の配列 `dist` を参照して比べる `[&](int a, int b) { return dist[a] > dist[b]; }` は、構造体では書きにくい。

C++17 のラムダ式の型は既定のコンストラクタを持たないので、`priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);` のように、ラムダ式の変数をコンストラクタに渡して作る。渡さないと g++ はコンパイルエラーにする。

## 決定

1. **`decltype(cmp)` を比べ方の型引数に使える**。`cmp` は `auto cmp = [](…) { … };` と宣言したラムダ式の変数。`priority_queue<T, vector<T>, decltype(cmp)>`・`set<T, decltype(cmp)>` の型の欄は、`priority_queue<int, vector<int>, decltype(cmp)>` と書く
2. **`pq(cmp)`・`s(cmp)` と、ラムダ式の変数を渡して作る**。写す（`auto pq2 = pq;`・`set<…> b = a;`）・代入するときは、比べ方のラムダ式も一緒に写す（キャプチャも同じものを持つ）
3. **比べ方は本物と同じ回数・同じ順に呼ぶ**（ADR-036 の決定 3 と同じ手順）。ステップ実行では、`push`・`insert` などの行からラムダ式の中に入る。`[&]` でキャプチャした変数は、ふだんのラムダ式と同じく、呼んだ時の値を読む
4. **誤りは g++ と同じ文面**：
   - ラムダ式を渡さずに作る：`priority_queue` は `no matching function for call to 'std::priority_queue<int, std::vector<int>, main()::<lambda(int, int)> >::priority_queue()'`（宣言の行）、`set` は `use of deleted function 'main()::<lambda(int, int)>::<lambda>()'`（g++ の誤りはライブラリの中だけで、利用者のプログラムの行を示さない。エンジンは宣言の行で止める）
   - ラムダ式の引数が要素と合わない：`no match for call to '(main()::<lambda(const std::string&, const std::string&)>) (int&, int&)'`（使った行。ADR-036 の決定 4 と同じ）
5. **広げないもの**（「まだ対応していません」と言う）：ラムダ式でない変数の `decltype`（`decltype(x) y = 2;` など）、`(cmp)` と写す元のほかの形で作ること（`set<int, decltype(cmp)> s(v.begin(), v.end(), cmp);` など）、`mutable` のラムダ式（前から「まだ」）。関数へのポインタの比べ方・フィールドのある比べ方の型・比べ方のオブジェクトを渡して作ることは、ADR-036 のまま

## 利用者に見える例（tests/adr-examples.test.js の ADR-037 例 1〜4）

例 1：次のプログラムは、g++ と同じく `1 2 0 3`・`fig kiwi apple` と書く（`3` は比べ方を呼んだ回数。本物と同じ回数だけ呼ぶ）。

```cpp
#include <iostream>
#include <queue>
#include <set>
#include <string>
#include <vector>
using namespace std;
int main() {
    vector<int> dist = {4, 1, 3};
    int calls = 0;
    auto cmp = [&](int a, int b) {
        calls++;
        return dist[a] > dist[b];
    };
    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);
    pq.push(0);
    pq.push(1);
    pq.push(2);
    while (!pq.empty()) {
        cout << pq.top() << " ";
        pq.pop();
    }
    cout << calls << endl;
    auto byLen = [](const string &a, const string &b) { return a.size() < b.size(); };
    set<string, decltype(byLen)> words(byLen);
    words.insert("kiwi");
    words.insert("apple");
    words.insert("fig");
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << endl;
    return 0;
}
```

例 2：例 1 をステップ実行すると、`pq.push(1);` の行（16 行）から 1 つ目のラムダ式に、`words.insert("apple");` の行（26 行）から 2 つ目のラムダ式に入る。最後まで進めると、型の欄は `pq` が `priority_queue<int, vector<int>, decltype(cmp)>`、`words` が `set<string, decltype(byLen)>`。

例 3：書き方の誤りは g++ と同じ文面で止める。`auto cmp = [](int a, int b) { return a > b; };` のあとの `priority_queue<int, vector<int>, decltype(cmp)> pq;`（ラムダ式を渡さない）→ `no matching function for call to 'std::priority_queue<int, std::vector<int>, main()::<lambda(int, int)> >::priority_queue()'`、`set<int, decltype(cmp)> s;` → `use of deleted function 'main()::<lambda(int, int)>::<lambda>()'`（どちらも宣言の行）。`string` を受け取るラムダ式を `int` の `priority_queue` の比べ方にして `push` する → `no match for call to '(main()::<lambda(const std::string&, const std::string&)>) (int&, int&)'`。

例 4：`int x = 1;` のあとの `decltype(x)`、`set<int, decltype(cmp)> s(v.begin(), v.end(), cmp);`、`mutable` のラムダ式の比べ方は「まだ対応していません」と言う（誤りとは言わない）。

## テスト

- 本物と比べる：`tests/cpp-cases/44_lambda_compare.cpp`（g++ の出力と、gdb の変数の状態の変化。`[&]` で `dist` を参照する `priority_queue`、`string` の長さで比べる `set`（insert・emplace・count・写してから erase・insert）、`[&calls]` で数を数える `set`、写した `priority_queue`）
- g++ と同じエラー：`tests/cpp-compile-errors/lambda_cmp_*.cpp`（3 本。`set` を渡さずに作る誤りは g++ が利用者のプログラムの行を示さないので、例 3 のテストで文面と行を確かめる）
- まだ対応していないもの：`tests/unsupported/cmp_decltype_lambda.cpp`（`(cmp)` のほかの形に直した）・`cmp_lambda_mutable.cpp`・`decltype.cpp`（そのまま）
- 例 1〜4：`tests/adr-examples.test.js`（例 1〜3 は直す前のコードで失敗することを確かめた。例 4 は残す「まだ」なので前から通る）。ADR-036 例 4 から、ラムダ式の比べ方の確かめを外した
