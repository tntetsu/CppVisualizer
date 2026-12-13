#include <set>
#include <vector>
using namespace std;

// ラムダ式の比べ方の set を、(cmp) のほかの形（範囲と比べ方）で作る（ADR-037 で残した）
int main() {
    auto cmp = [](int a, int b) { return a > b; };
    vector<int> v = {1, 2};
    set<int, decltype(cmp)> s(v.begin(), v.end(), cmp);
    s.insert(3);
    return 0;
}
