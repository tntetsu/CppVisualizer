// queue・stack・priority_queue・set（ADR-034）：{ } の並びで queue を作る
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    queue<int> q = {1, 2};
    cout << q.size() << endl;
    return 0;
}
