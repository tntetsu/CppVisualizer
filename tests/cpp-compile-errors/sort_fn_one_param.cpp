// sort の比べ方に、引数が 1 つの関数を渡す（g++ はライブラリの中の呼び出しの誤り。ADR-045 の追記）
#include <algorithm>
#include <vector>
bool cmp(int a) { return a > 0; }
int main() {
    std::vector<int> v = {2, 1};
    std::sort(v.begin(), v.end(), cmp);
    return v[0];
}
