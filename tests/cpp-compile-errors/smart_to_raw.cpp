// スマートポインタ（ADR-046）：unique_ptr をポインタの変数に入れる
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p = make_unique<int>(1);
    int *r = p;
    cout << *r << endl;
    return 0;
}
