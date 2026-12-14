// スマートポインタ（ADR-046）：ポインタを = で unique_ptr に入れて初期化
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p = new int(3);
    cout << *p << endl;
    return 0;
}
