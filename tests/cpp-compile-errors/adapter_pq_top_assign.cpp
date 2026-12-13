// queue・stack・priority_queue・set（ADR-034）：priority_queue の top に代入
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
    pq.push(1);
    pq.top() = 2;
    return 0;
}
