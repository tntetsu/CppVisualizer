#include <iostream>
using namespace std;
struct Point {
    int x;
    int y;
};
template <typename T>
T maxOf(T a, T b) {
    return a > b ? a : b;
}
int main() {
    Point p = {1, 2};
    Point q = {3, 4};
    Point r = maxOf(p, q);
    cout << r.x << endl;
    return 0;
}
