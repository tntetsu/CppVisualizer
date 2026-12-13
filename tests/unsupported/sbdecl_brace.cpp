// 構造化束縛の宣言（ADR-035）：{ } の初期化 はまだ
#include <iostream>
#include <utility>
using namespace std;

int main() {
    pair<int, int> p(1, 2);
    auto [a, b]{p};
    cout << a << b << endl;
    return 0;
}
