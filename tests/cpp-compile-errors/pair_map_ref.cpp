// pair（ADR-033）：map の要素を pair<キー, 値> & で受け取る（キーは const）
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    map<string, int> m;
    m["a"] = 1;
    for (pair<string, int>& kv : m) {
        kv.second = 2;
    }
    return 0;
}
