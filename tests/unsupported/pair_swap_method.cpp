// pair（ADR-033）：p.swap(q) はまだ（swap(p, q) は動く）
#include <iostream>
#include <utility>
#include <vector>
using namespace std;
int main() {
    pair<int, int> p(1, 2);
    pair<int, int> q(3, 4);
    p.swap(q);
    cout << p.first << endl;
    return 0;
}
