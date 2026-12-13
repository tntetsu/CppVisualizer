// queue・stack・priority_queue・set（ADR-034）：stack に front はない
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    stack<int> s;
    s.push(1);
    cout << s.front() << endl;
    return 0;
}
