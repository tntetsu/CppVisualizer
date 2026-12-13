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
    bool operator()(int a, int b) const {
        return a > b;
    }
};
int main() {
    set<int, Cmp> s(Cmp{});
    s.insert(1);
    return 0;
}
