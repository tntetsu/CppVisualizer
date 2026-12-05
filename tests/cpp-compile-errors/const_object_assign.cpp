#include <iostream>
using namespace std;

struct Point {
    int x, y;
};

int main() {
    const Point origin = {0, 0};
    Point p = {1, 2};
    origin = p;
    cout << origin.x << endl;
    return 0;
}
