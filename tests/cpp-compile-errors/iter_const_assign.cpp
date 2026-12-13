// イテレーター（ADR-038）：const_iterator の指す要素に代入する
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    vector<int>::const_iterator it = v.begin();
    *it = 5;
    return 0;
}
