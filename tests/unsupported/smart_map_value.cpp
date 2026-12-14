// スマートポインタ（ADR-046）：map の値にスマートポインタ はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;

int main() {
    map<int, unique_ptr<int>> m;
    m[1] = make_unique<int>(2);
    cout << *m[1] << endl;
    return 0;
}
