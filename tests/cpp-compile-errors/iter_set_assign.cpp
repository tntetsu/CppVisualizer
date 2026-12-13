// イテレーター（ADR-038）：set のイテレーターの指す要素に代入する（set の要素は書き換えられない）
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    set<int> s = {1, 2};
    auto it = s.begin();
    *it = 5;
    return 0;
}
