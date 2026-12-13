// イテレーター（ADR-038）：find の範囲の始めと終わりの型が違う
#include <vector>
#include <algorithm>
#include <iterator>
using namespace std;
int main() {
    vector<int> v = {1};
    int a[2] = {1, 2};
    find(v.begin(), a + 2, 1);
    return 0;
}
