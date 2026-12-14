// スマートポインタ（ADR-046）：unique_ptr にないメソッド
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p = make_unique<int>(1);
    cout << p.use_count() << endl;
    return 0;
}
