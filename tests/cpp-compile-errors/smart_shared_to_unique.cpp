// スマートポインタ（ADR-046）：shared_ptr から unique_ptr を作る
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    shared_ptr<int> s = make_shared<int>(1);
    unique_ptr<int> u = s;
    cout << *u << endl;
    return 0;
}
