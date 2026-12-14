// 条件の関数の引数の数が合わない（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    int n = count_if(v.begin(), v.end(), [](int a, int b) { return a < b; });
    return 0;
}
