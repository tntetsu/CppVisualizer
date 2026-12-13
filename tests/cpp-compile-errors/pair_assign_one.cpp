// pair（ADR-033）：{ } の値が 1 つの代入
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p;
    p = {1};
    cout << p.first << endl;
    return 0;
}
