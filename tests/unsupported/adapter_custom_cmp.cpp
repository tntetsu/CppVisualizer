// queue・stack・priority_queue・set（ADR-034）：自分で書いた比べ方の型 はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
struct Cmp {
    bool operator()(int a, int b) const {
        return a > b;
    }
};
int main() {
    priority_queue<int, vector<int>, Cmp> pq;
    pq.push(3);
    cout << pq.top() << endl;
    return 0;
}
