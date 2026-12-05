#include <iostream>
using namespace std;

class C {
public:
    C() : id(0) {
        cout << "make " << id << endl;
    }
    C(int v) : id(v) {
        cout << "make " << id << endl;
    }
    ~C() {
        cout << "bye " << id << endl;
    }
    int id;
};

struct P {
    int x = 7;
};

class Box {
public:
    Box() : count(2) {
        cout << "box" << endl;
    }
    C items[2];
    int count;
};

struct Plain {
    C items[2];
};

C g[2];

int main() {
    C a[2];
    cout << "-1" << endl;
    C b[3] = {C(1), C(2)};
    cout << "-2" << endl;
    C c[2] = {5, 6};
    cout << "-3" << endl;
    C m[2][2];
    cout << "-4" << endl;
    P ps[2];
    cout << ps[1].x << endl;
    {
        C inner[2] = {C(8), C(9)};
    }
    Box bx;
    cout << bx.count << endl;
    Plain pl;
    cout << pl.items[1].id << endl;
    C *q = new C[2];
    delete[] q;
    cout << "end" << endl;
    return 0;
}
