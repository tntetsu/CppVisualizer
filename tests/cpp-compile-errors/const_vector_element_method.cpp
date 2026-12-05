#include <iostream>
#include <vector>
using namespace std;

struct Point {
    int x, y;
    void move(int dx) {
        x += dx;
    }
};

int main() {
    const vector<Point> ps = {{1, 2}, {3, 4}};
    ps[0].move(5);
    cout << ps[0].x << endl;
    return 0;
}
