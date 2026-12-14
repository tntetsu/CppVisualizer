// スマートポインタ（ADR-046）：クラスのオブジェクトの std::move はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;
struct P {
    int x;
    unique_ptr<int> p;
};
int main() {
    P a;
    a.x = 1;
    P b = move(a);
    cout << b.x << endl;
    return 0;
}
