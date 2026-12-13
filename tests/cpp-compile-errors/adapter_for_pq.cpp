// queue・stack・priority_queue・set（ADR-034）：範囲 for で priority_queue を繰り返す
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    priority_queue<int> pq;
    for (int x : pq) {
        cout << x << endl;
    }
    return 0;
}
