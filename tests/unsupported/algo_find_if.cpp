// イテレーター（ADR-038）：条件の関数を渡す find_if はまだ
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    vector<int> v = {1, 5, 2};
    auto it = find_if(v.begin(), v.end(), [](int x) { return x > 3; });
    cout << *it << endl;
    return 0;
}
