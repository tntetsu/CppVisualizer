// sort の比べ方に、void を返す関数を渡す（ADR-045 の追記）
#include <algorithm>
#include <vector>
void cmp(int a, int b) { }
int main() {
    std::vector<int> v = {2, 1};
    std::sort(v.begin(), v.end(), cmp);
    return v[0];
}
