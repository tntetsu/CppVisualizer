#include <queue>
#include <set>
#include <vector>
#include <functional>
using namespace std;
struct Node {
    int d;
    int v;
};
struct Cmp {
    bool operator()(const Node &a, const Node &b) const {
        return a.d > b.d;
    }
};
int main() {
    priority_queue<int, vector<int>, Cmp> pq;
    pq.push(1);
    return 0;
}
