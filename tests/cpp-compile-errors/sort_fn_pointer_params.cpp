// sort の比べ方に、ポインタを受け取る関数を渡す（ADR-045 の追記）
#include <algorithm>
#include <vector>
bool cmp(int *a, int *b) { return *a > *b; }
int main() {
    std::vector<int> v = {2, 1};
    std::sort(v.begin(), v.end(), cmp);
    return v[0];
}
