#include <iostream>
using namespace std;

struct Vec {
    int x;
    Vec operator+(const Vec &o) const {
        Vec r = {x + o.x};
        return r;
    }
};

int main() {
    Vec a = {1};
    cout << a << endl;
    return 0;
}
