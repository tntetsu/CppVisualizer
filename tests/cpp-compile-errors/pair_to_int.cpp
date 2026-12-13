// pair（ADR-033）：pair は数に変換できない
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p(1, 2);
    int x = p;
    cout << x << endl;
    return 0;
}
