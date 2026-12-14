// スマートポインタ（ADR-046）：デリーター（2 つ目の型引数） はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;
struct Del {
    void operator()(int *p) const {
        delete p;
    }
};
int main() {
    unique_ptr<int, Del> p(new int(1));
    cout << *p << endl;
    return 0;
}
