// pair（ADR-033）：map の要素のキーは const
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    map<string, int> m;
    m["a"] = 1;
    for (pair<const string, int>& kv : m) {
        kv.first = "b";
    }
    return 0;
}
