// イテレーター（ADR-038）：const の vector から iterator を作る
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    const vector<int> v = {1, 2};
    vector<int>::iterator it = v.begin();
    cout << *it << endl;
    return 0;
}
