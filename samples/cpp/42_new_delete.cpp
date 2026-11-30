#include <iostream>
using namespace std;

struct Point {
    int x;
    int y;
};

int main() {
    int *p = new int(5);
    *p += 1;
    cout << *p << endl;
    delete p;
    int n = 4;
    int *a = new int[n];
    for (int i = 0; i < n; i++) {
        a[i] = i * i;
    }
    int sum = 0;
    for (int i = 0; i < n; i++) {
        sum += a[i];
    }
    cout << sum << endl;
    delete[] a;
    Point *pt = new Point;
    pt->x = 3;
    pt->y = 4;
    cout << pt->x + pt->y << endl;
    delete pt;
    double *d = new double();
    cout << *d << endl;
    delete d;
    int *q = nullptr;
    delete q;
    bool *flags = new bool[2];
    flags[0] = true;
    flags[1] = false;
    cout << flags[0] << flags[1] << endl;
    delete[] flags;
    return 0;
}
