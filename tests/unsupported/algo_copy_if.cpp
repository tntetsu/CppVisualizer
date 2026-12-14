// 条件の関数を渡す copy_if はまだ（find_if は ADR-045 で動くようにした。ADR-038 の algo_find_if.cpp から替えた）
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    vector<int> v = {1, 5, 2}, w(3);
    copy_if(v.begin(), v.end(), w.begin(), [](int x) { return x > 1; });
    cout << w[0] << endl;
    return 0;
}
