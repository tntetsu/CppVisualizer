// スマートポインタ（ADR-046）：const の unique_ptr の reset
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    const unique_ptr<int> p = make_unique<int>(1);
    p.reset();
    cout << (p == nullptr) << endl;
    return 0;
}
