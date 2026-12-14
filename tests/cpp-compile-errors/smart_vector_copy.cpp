// スマートポインタ（ADR-046）：unique_ptr の vector を写す
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    vector<unique_ptr<int>> v;
    auto w = v;
    cout << w.size() << endl;
    return 0;
}
