// スマートポインタ（ADR-046）：unique_ptr を cout に書く
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p = make_unique<int>(1);
    cout << p << endl;
    return 0;
}
