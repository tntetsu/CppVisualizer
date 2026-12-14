// スマートポインタ（ADR-046）：weak_ptr に *
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    shared_ptr<int> s = make_shared<int>(1);
    weak_ptr<int> w = s;
    cout << *w << endl;
    return 0;
}
