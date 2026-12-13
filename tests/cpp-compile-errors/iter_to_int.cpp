// イテレーター（ADR-038）：イテレーターを int の変数に入れる
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    int x = v.begin();
    cout << x << endl;
    return 0;
}
