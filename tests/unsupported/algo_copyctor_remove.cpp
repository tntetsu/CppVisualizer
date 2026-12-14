// 写すコンストラクタを書いたクラスの要素を remove_if で詰めることはまだ（ライブラリの中のコピー・ムーブの呼び出しを本物どおりに見せられない。ADR-045）
#include <iostream>
#include <algorithm>
using namespace std;
struct Item {
    int v;
    Item(int x) : v(x) {}
    Item(const Item &o) : v(o.v) {}
};
int main() {
    Item a[2] = {Item(1), Item(2)};
    Item *e = remove_if(a, a + 2, [](const Item &t) { return t.v > 1; });
    cout << (e - a) << endl;
    return 0;
}
