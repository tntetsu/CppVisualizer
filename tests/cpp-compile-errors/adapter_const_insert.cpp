// queue・stack・priority_queue・set（ADR-034）：const の set に insert
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    const set<int> s;
    s.insert(1);
    return 0;
}
