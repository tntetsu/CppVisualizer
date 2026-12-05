#include <iostream>
using namespace std;

struct Point {
    int x, y;
};

void moveRight(Point *p) {
    p->x++;
}

void show(const Point *p) {
    moveRight(p);
    cout << p->x << endl;
}

int main() {
    Point pt = {1, 2};
    show(&pt);
    return 0;
}
