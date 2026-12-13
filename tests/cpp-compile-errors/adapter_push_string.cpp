// queue・stack・priority_queue・set（ADR-034）：queue<int> に文字列を push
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
    q.push("a");
    return 0;
}
