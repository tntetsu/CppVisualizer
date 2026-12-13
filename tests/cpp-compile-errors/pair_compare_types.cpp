// pair（ADR-033）：型の違う pair は比べられない
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p(1, 2);
    pair<long, int> q(1, 2);
    cout << (p < q) << endl;
    return 0;
}
