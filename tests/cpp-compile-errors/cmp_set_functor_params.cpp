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
    set<int, Cmp> s;
    s.insert(1);
    return 0;
}
