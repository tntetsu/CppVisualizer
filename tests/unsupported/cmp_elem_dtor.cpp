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
struct R {
    int d;
    ~R() {
    }
    bool operator<(const R &o) const {
        return d < o.d;
    }
};
int main() {
    priority_queue<R> pq;
    pq.push(R{1});
    return 0;
}
