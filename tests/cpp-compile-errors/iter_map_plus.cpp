// イテレーター（ADR-038）：map のイテレーターに整数を足す
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    map<string, int> m = {{"a", 1}};
    auto it = m.begin() + 1;
    cout << it->first << endl;
    return 0;
}
