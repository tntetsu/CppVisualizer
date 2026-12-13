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
    priority_queue<pair<Node, int>> pq;
    pq.push({{1, 2}, 3});
    return 0;
}
