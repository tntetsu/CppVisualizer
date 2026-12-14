// unique に等しさの関数を渡すことはまだ（ADR-045）
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    vector<int> v = {1, 2, 4, 5};
    auto e = unique(v.begin(), v.end(), [](int a, int b) { return b - a == 1; });
    cout << (e - v.begin()) << endl;
    return 0;
}
