// pair（ADR-033）：make_pair に値 1 つ
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    auto p = make_pair(1);
    cout << p.first << endl;
    return 0;
}
