// スマートポインタ（ADR-046）：const の unique_ptr を move
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    const unique_ptr<int> p = make_unique<int>(1);
    unique_ptr<int> q = move(p);
    cout << *q << endl;
    return 0;
}
