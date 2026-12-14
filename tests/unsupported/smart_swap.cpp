// スマートポインタ（ADR-046）：unique_ptr の swap はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;

int main() {
    auto a = make_unique<int>(1);
    auto b = make_unique<int>(2);
    a.swap(b);
    cout << *a << *b << endl;
    return 0;
}
