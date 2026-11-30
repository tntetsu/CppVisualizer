#include <iostream>
using namespace std;

int area(int w, int h);
double area(double r);
void print(const int &x);
void print(double x);

int main() {
    cout << area(2, 3) << " " << area(1.0) << endl;
    int v = 4;
    print(v);
    print(5);
    print(2.5);
    cerr << "to stderr" << endl;
    return 0;
}

int area(int w, int h) {
    return w * h;
}

double area(double r) {
    return 3.0 * r * r;
}

void print(const int &x) {
    cout << "ref " << x << endl;
}

void print(double x) {
    cout << "double " << x << endl;
}
