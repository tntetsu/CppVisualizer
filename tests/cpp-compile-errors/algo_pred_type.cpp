// 渡すラムダ式の引数の型が要素と合わない（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    auto it = find_if(v.begin(), v.end(), [](string s) { return s.empty(); });
    return 0;
}
