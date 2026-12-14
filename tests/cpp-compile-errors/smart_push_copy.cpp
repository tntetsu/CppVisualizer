// スマートポインタ（ADR-046）：unique_ptr を push_back で写す
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    vector<unique_ptr<int>> v;
    unique_ptr<int> p = make_unique<int>(1);
    v.push_back(p);
    cout << v.size() << endl;
    return 0;
}
