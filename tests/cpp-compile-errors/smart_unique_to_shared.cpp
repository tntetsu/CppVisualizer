// スマートポインタ（ADR-046）：unique_ptr を写して shared_ptr を作る（move を書き忘れる）
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

int main() {
    unique_ptr<int> u = make_unique<int>(1);
    shared_ptr<int> s = u;
    cout << *s << endl;
    return 0;
}
