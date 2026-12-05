#include <iostream>
using namespace std;

struct Vec {
    int x, y;
    Vec operator+(const Vec &o) {
        return Vec{x + o.x, y + o.y};
    }
};

int main() {
    const Vec a = {1, 2};
    Vec b = {3, 4};
    Vec c = a + b;
    cout << c.x << " " << c.y << endl;
    return 0;
}
