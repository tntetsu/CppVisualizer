// pair（ADR-033）：多重定義した関数の引数に { } を書くのはまだ（候補が 1 つの関数は動く）
#include <iostream>
#include <utility>
using namespace std;
int f(pair<int, int> p) {
    return p.first;
}
int f(int x) {
    return x;
}
int main() {
    cout << f({1, 2}) << endl;
    return 0;
}
