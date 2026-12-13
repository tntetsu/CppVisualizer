// queue・stack・priority_queue・set（ADR-034）：q.swap(r) はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    queue<int> q;
    queue<int> r;
    q.push(1);
    q.swap(r);
    cout << r.size() << endl;
    return 0;
}
