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
    int x;
};
int main() {
    priority_queue<int, vector<int>, Cmp> pq;
    pq.push(1);
    return 0;
}
