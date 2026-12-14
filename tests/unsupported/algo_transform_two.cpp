// 2 つの範囲の transform はまだ（ADR-045）
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    vector<int> a = {1, 2}, b = {3, 4}, c(2);
    transform(a.begin(), a.end(), b.begin(), c.begin(), [](int x, int y) { return x + y; });
    cout << c[0] << endl;
    return 0;
}
