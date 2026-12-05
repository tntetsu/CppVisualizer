#include <iostream>
using namespace std;

class C {
public:
    C() {
        cout << "make" << endl;
    }
    C(const C &o) {
        n = o.n + 1;
        cout << "copy " << n << endl;
    }
    int n = 0;
};

struct Holder {
    C c;
    int k;
};

void take(C c) {
    cout << "take " << c.n << endl;
}

C give(C c) {
    return c;
}

C glob;

C fromGlobal() {
    return glob;
}

int main() {
    C a;
    cout << "-1" << endl;
    C b(a);
    cout << "-2" << endl;
    C b2 = a;
    cout << "-3" << endl;
    take(a);
    cout << "-4" << endl;
    C g = give(a);
    cout << "-5" << endl;
    C h = fromGlobal();
    cout << "-6" << endl;
    Holder h1;
    Holder h2 = h1;
    cout << "-7" << endl;
    Holder h3(h1);
    cout << "-8" << endl;
    C e{a};
    cout << b2.n << g.n << h.n << h2.c.n << endl;
    cout << "end" << endl;
    return 0;
}
