// queue・stack・priority_queue・set（ADR-034）：同じ vector の v.begin(), v.end() のほかの範囲から set を作ることはまだ
#include <iostream>
#include <set>
#include <vector>
using namespace std;
int main() {
    vector<int> v = {3, 1, 2};
    vector<int> w = v;
    set<int> s(v.begin(), v.begin());
    cout << s.size() << w.size() << endl;
    return 0;
}
