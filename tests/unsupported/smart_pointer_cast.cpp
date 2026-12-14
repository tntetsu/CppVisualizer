// スマートポインタ（ADR-046）：dynamic_pointer_cast はまだ
#include <iostream>
#include <memory>
#include <vector>
#include <map>
using namespace std;
struct B {
    virtual ~B() {}
};
struct D : B {
    int x = 1;
};
int main() {
    shared_ptr<B> b = make_shared<D>();
    shared_ptr<D> d = dynamic_pointer_cast<D>(b);
    cout << d->x << endl;
    return 0;
}
