// queue・stack・priority_queue・set（ADR-034）：set に [ ] を付ける
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    set<int> s = {1, 2};
    cout << s[0] << endl;
    return 0;
}
