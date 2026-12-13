// pair（ADR-033）：数から pair は作れない
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p = 5;
    cout << p.first << endl;
    return 0;
}
