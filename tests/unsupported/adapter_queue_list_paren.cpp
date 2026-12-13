// queue・stack・priority_queue・set（ADR-034）：{ } の並びを ( ) に入れて作る queue はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    queue<int> q({1, 2, 3});
    cout << q.front() << endl;
    return 0;
}
