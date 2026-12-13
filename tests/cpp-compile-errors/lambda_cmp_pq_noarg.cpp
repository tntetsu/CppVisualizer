#include <iostream>
#include <queue>
#include <set>
#include <vector>
using namespace std;

int main() {
    auto cmp = [](int a, int b) { return a > b; };
    priority_queue<int, vector<int>, decltype(cmp)> pq;
    pq.push(1);
    return 0;
}
