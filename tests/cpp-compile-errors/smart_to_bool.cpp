// スマートポインタ（ADR-046）：unique_ptr を bool の変数に入れる
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p;
    bool b = p;
    cout << b << endl;
    return 0;
}
