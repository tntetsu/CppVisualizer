// queue・stack・priority_queue・set（ADR-034）：set の contains は C++20
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    set<int> s;
    cout << s.contains(1) << endl;
    return 0;
}
