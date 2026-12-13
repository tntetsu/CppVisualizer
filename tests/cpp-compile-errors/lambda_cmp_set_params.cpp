#include <iostream>
#include <queue>
#include <set>
#include <vector>
using namespace std;

int main() {
    auto cmp = [](const string &a, const string &b) { return a < b; };
    set<int, decltype(cmp)> s(cmp);
    s.insert(1);
    return 0;
}
