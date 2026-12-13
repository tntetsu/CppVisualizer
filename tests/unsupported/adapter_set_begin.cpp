// queue・stack・priority_queue・set（ADR-034）：*s.begin() はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    set<int> s = {3, 1};
    cout << *s.begin() << endl;
    return 0;
}
