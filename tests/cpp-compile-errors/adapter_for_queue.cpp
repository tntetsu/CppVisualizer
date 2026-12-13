// queue・stack・priority_queue・set（ADR-034）：範囲 for で queue を繰り返す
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
    for (int x : q) {
        cout << x << endl;
    }
    return 0;
}
