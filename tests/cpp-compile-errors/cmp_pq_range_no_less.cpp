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
    vector<Node> v = {{1, 2}};
    priority_queue<Node> pq(v.begin(), v.end());
    return 0;
}
