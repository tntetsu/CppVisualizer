// イテレーター（ADR-038）：比べ方の関数を渡す max_element はまだ
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    vector<int> v = {1, 5, 2};
    auto it = max_element(v.begin(), v.end(), [](int a, int b) { return a > b; });
    cout << *it << endl;
    return 0;
}
