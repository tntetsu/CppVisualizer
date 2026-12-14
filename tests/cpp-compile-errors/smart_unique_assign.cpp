// スマートポインタ（ADR-046）：unique_ptr を = で写す
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p = make_unique<int>(1);
    unique_ptr<int> q;
    q = p;
    cout << *q << endl;
    return 0;
}
