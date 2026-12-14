// スマートポインタ（ADR-046）：unique_ptr を値で渡す（move を書き忘れる）
#include <iostream>
#include <memory>
#include <vector>
using namespace std;
int f(unique_ptr<int> x) {
    return *x;
}
int main() {
    unique_ptr<int> p = make_unique<int>(1);
    cout << f(p) << endl;
    return 0;
}
