// イテレーター（ADR-038）：auto で受けたイテレーターに * で整数を掛ける
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    string s = "abc";
    auto it = s.begin();
    auto x = it * 2;
    return 0;
}
