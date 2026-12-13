// 構造化束縛の宣言（ADR-035）：関数の外の構造化束縛の宣言 はまだ
#include <iostream>
#include <utility>
using namespace std;
pair<int, int> p(1, 2);
auto [a, b] = p;
int main() {
    cout << a << b << endl;
    return 0;
}
