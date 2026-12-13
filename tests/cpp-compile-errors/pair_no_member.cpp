// pair（ADR-033）：フィールドは first と second だけ
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p(1, 2);
    cout << p.third << endl;
    return 0;
}
