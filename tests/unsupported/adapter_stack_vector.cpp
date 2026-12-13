// queue・stack・priority_queue・set（ADR-034）：stack<int, vector<int>> はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    stack<int, vector<int>> s;
    s.push(1);
    cout << s.top() << endl;
    return 0;
}
