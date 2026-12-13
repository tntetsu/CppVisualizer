#include <iostream>
#include <map>
#include <utility>
using namespace std;
int main() {
    map<pair<int, int>, int> m;
    m[{1, 2}] = 3;
    cout << m.size() << endl;
    return 0;
}
