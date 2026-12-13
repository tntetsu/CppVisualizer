// queue・stack・priority_queue・set（ADR-034）：s.insert(x).second はまだ
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <functional>
using namespace std;
int main() {
    set<int> s;
    if (s.insert(1).second) {
        cout << "new" << endl;
    }
    return 0;
}
