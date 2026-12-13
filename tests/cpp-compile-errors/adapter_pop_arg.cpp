// queue・stack・priority_queue・set（ADR-034）：pop に引数を渡す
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
    q.pop(1);
    return 0;
}
