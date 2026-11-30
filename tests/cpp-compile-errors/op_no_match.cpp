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
    Vec b = {2};
    Vec c = a - b;
    return c.x;
}
