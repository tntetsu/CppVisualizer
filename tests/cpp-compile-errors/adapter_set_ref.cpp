// queue・stack・priority_queue・set（ADR-034）：set の要素は const（範囲 for の参照）
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <functional>
using namespace std;
int main() {
    set<int> s = {1, 2};
    for (int &x : s) {
        x++;
    }
    return 0;
}
