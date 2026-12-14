// スマートポインタ（ADR-046）：weak_ptr をそのまま条件にする
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    weak_ptr<int> w;
    if (w) {
        cout << "x" << endl;
    }
    return 0;
}
