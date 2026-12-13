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
bool cmpf(int a, int b) {
    return a > b;
}
int main() {
    set<int, bool (*)(int, int)> s(cmpf);
    s.insert(1);
    return 0;
}
