#include <queue>
#include <set>
#include <vector>
#include <functional>
using namespace std;
struct Node {
    int d;
    int v;
};

int main() {
    set<Node> s;
    s.emplace(Node{1, 2});
    return 0;
}
