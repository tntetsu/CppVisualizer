// queue・stack・priority_queue・set（ADR-034）：{ } の並びで priority_queue を作る
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    priority_queue<int> pq = {3, 1};
    cout << pq.size() << endl;
    return 0;
}
