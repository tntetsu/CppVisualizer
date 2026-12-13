// pair（ADR-033）：pair は cout << で書けない
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p(1, 2);
    cout << p << endl;
    return 0;
}
