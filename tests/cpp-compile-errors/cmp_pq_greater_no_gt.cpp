#include <queue>
#include <set>
#include <vector>
#include <functional>
using namespace std;
struct Node {
    int d;
    int v;
};
bool operator<(const Node &a, const Node &b) {
    return a.d < b.d;
}
int main() {
    priority_queue<Node, vector<Node>, greater<Node>> pq;
    pq.push({1, 2});
    return 0;
}
