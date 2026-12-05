#include <iostream>
using namespace std;

struct Point {
    int x;
    int y;
};

void move(const Point &p) {
    p.x = p.x + 1;
}

int main() {
    Point p = {1, 2};
    move(p);
    cout << p.x << endl;
    return 0;
}
