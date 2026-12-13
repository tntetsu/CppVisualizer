// queue・stack・priority_queue・set（ADR-034）：operator< を書いた構造体の priority_queue はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
struct Node {
    int d;
    bool operator<(const Node &o) const {
        return d < o.d;
    }
};
int main() {
    priority_queue<Node> pq;
    pq.push({3});
    cout << pq.top().d << endl;
    return 0;
}
