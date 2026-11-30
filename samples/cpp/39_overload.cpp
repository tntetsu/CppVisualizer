#include <iostream>
using namespace std;

int square(int x) {
    return x * x;
}

double square(double x) {
    return x * x;
}

void show(int x) {
    cout << "int " << x << endl;
}

void show(double x) {
    cout << "double " << x << endl;
}

void show(char c) {
    cout << "char " << c << endl;
}

void show(const char *s) {
    cout << "string " << s << endl;
}

void show(int a, int b) {
    cout << "two " << a << " " << b << endl;
}

int main() {
    cout << square(3) << " " << square(1.5) << endl;
    show(1);
    show(2.5);
    show('z');
    show("hello");
    show(3, 4);
    short s = 7;
    show(s);
    float f = 0.25f;
    show(f);
    bool b = true;
    show(b);
    long big = 5;
    show(square(4));
    return 0;
}
