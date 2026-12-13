// queue・stack・priority_queue・set（ADR-034）：s.find(x) はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    set<int> s = {1, 2};
    if (s.find(1) != s.end()) {
        cout << "yes" << endl;
    }
    return 0;
}
