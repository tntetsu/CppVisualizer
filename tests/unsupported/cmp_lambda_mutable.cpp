#include <queue>
#include <vector>
using namespace std;

// mutable のラムダ式の比べ方（mutable のラムダ式はまだ。ADR-037 で残した）
int main() {
    int n = 0;
    auto cmp = [n](int a, int b) mutable { n++; return a < b; };
    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);
    pq.push(1);
    return 0;
}
