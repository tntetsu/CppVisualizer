// 構造化束縛の宣言（ADR-035）：sbcount
#include <iostream>
#include <utility>
#include <string>
using namespace std;
pair<int, int> f() { return {1, 2}; }
int main() {
    pair<int, int> p(1, 2);
    auto [a] = p;
    cout << a;
    return 0;
}
