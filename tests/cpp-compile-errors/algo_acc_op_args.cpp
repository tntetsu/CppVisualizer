// accumulate の関数の引数の数が合わない（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    int s = accumulate(v.begin(), v.end(), 0, [](int a) { return a; });
    return 0;
}
