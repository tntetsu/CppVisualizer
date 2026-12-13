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
    bool operator()(int a, int b) {
        return a > b;
    }
};
int main() {
    set<int, Cmp> s;
    s.insert(1);
    return 0;
}
