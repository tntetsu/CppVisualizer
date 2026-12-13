// queue・stack・priority_queue・set（ADR-034）：set に push はない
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
    s.push(1);
    return 0;
}
