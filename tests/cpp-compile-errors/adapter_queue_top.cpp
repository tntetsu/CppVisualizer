// queue・stack・priority_queue・set（ADR-034）：queue に top はない
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    queue<int> q;
    q.push(1);
    cout << q.top() << endl;
    return 0;
}
