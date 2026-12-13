// pair（ADR-033）：get<0>(p) はまだ
#include <iostream>
#include <utility>
#include <vector>
using namespace std;
int main() {
    pair<int, int> p(1, 2);
    cout << get<0>(p) << endl;
    return 0;
}
