// イテレーター（ADR-038）：set のイテレーターを < で比べる
#include <iostream>
#include <vector>
#include <string>
#include <map>
#include <set>
using namespace std;
int main() {
    set<int> s = {1, 2};
    set<int>::iterator a = s.begin();
    if (a < s.end()) {
        cout << *a << endl;
    }
    return 0;
}
