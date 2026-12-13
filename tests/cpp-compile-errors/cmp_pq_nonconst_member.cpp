#include <queue>
#include <set>
#include <vector>
#include <functional>
using namespace std;
struct Node {
    int d;
    int v;
};
struct M {
    int d;
    bool operator<(const M &o) {
        return d < o.d;
    }
};
int main() {
    priority_queue<M> pq;
    pq.push({1});
    return 0;
}
