// queue・stack・priority_queue・set（ADR-034）：set<int> に文字列を insert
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
    s.insert("a");
    return 0;
}
