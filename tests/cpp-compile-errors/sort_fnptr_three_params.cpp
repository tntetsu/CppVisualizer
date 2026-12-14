// sort の比べ方に、引数が 3 つの関数へのポインタを渡す（ADR-045 の追記）
#include <algorithm>
#include <vector>
bool cmp3(int a, int b, int c) { return a > b + c; }
bool (*const cmp)(int, int, int) = cmp3;
int main() {
    std::vector<int> v = {2, 1};
    std::sort(v.begin(), v.end(), cmp);
    return v[0];
}
