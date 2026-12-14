// スマートポインタ（ADR-046）：型の違う make_unique
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> p = make_unique<double>(1.5);
    cout << *p << endl;
    return 0;
}
