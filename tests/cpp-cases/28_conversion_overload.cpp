#include <iostream>
#include <string>
using namespace std;

class Meter {
    int v;
public:
    Meter(int x) : v(x) {}
    operator int() const {
        return v;
    }
};

void show(int x) {
    cout << "int " << x << endl;
}

void show(double x) {
    cout << "double " << x << endl;
}

void show(string s) {
    cout << "string " << s << endl;
}

int main() {
    Meter m(7);
    show(m);
    show(2.5);
    show("abc");
    return 0;
}
