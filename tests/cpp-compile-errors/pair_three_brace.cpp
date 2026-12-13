// pair（ADR-033）：{ } の値が 3 つ
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<int, int> p = {1, 2, 3};
    cout << p.first << endl;
    return 0;
}
