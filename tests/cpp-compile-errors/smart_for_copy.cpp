// スマートポインタ（ADR-046）：範囲 for で unique_ptr を値として受け取る
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    vector<unique_ptr<int>> v;
    v.push_back(make_unique<int>(1));
    for (auto x : v) {
        cout << *x << endl;
    }
    return 0;
}
