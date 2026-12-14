// スマートポインタ（ADR-046）：ポインタを unique_ptr に = で入れる
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p;
    p = new int(2);
    cout << *p << endl;
    return 0;
}
