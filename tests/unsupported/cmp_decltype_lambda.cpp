#include <queue>
#include <set>
#include <map>
#include <vector>
#include <functional>
using namespace std;
struct Node {
    int d;
    int v;
    bool operator<(const Node &o) const {
        return d < o.d;
    }
};

int main() {
    auto cmp = [](int a, int b) { return a > b; };
    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);
    pq.push(1);
    return 0;
}
