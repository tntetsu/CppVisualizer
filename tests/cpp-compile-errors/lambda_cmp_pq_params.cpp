#include <iostream>
#include <queue>
#include <set>
#include <vector>
using namespace std;

int main() {
    auto cmp = [](const string &a, const string &b) { return a < b; };
    priority_queue<int, vector<int>, decltype(cmp)> pq(cmp);
    pq.push(1);
    return 0;
}
