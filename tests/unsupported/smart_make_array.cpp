// スマートポインタ（ADR-046）：make_unique<int[]>(n) はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;

int main() {
    auto a = make_unique<int[]>(3);
    a[0] = 1;
    cout << a[0] << endl;
    return 0;
}
