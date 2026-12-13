// pair（ADR-033）：const の pair のフィールドへの代入
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    const pair<int, int> p(1, 2);
    p.first = 3;
    cout << p.first << endl;
    return 0;
}
