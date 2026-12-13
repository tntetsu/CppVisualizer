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
struct Cmp {
    int k = 1;
    bool operator()(int a, int b) const {
        return a * k > b * k;
    }
};
int main() {
    priority_queue<int, vector<int>, Cmp> pq;
    pq.push(1);
    return 0;
}
