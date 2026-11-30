#include <iostream>
using namespace std;

class Meter {
    int v;
public:
    Meter(int x) : v(x) {}
    operator int() const {
        return v;
    }
};

class Flag {
    bool on;
public:
    Flag(bool b) : on(b) {}
    explicit operator bool() const {
        return on;
    }
};

class Ratio {
    int n;
    int d;
public:
    Ratio(int a, int b) : n(a), d(b) {}
    operator double() const {
        return (double)n / d;
    }
};

int twice(int x) {
    return 2 * x;
}

int toInt(const Meter &m) {
    return m;
}

int main() {
    Meter m(5);
    int a = m;
    int b = m + 1;
    int c = twice(m);
    a += m;
    bool big = m > 3;
    Flag f(true);
    if (f) {
        cout << "on" << endl;
    }
    bool g = static_cast<bool>(f);
    bool h = !f;
    bool both = f && big;
    Ratio r(1, 4);
    double x = r;
    double y = r * 2;
    int z = int(r);
    int w = static_cast<int>(m) + toInt(m);
    cout << m << " " << r << endl;
    cout << a << " " << b << " " << c << " " << big << endl;
    cout << g << " " << h << " " << both << endl;
    cout << x << " " << y << " " << z << " " << w << endl;
    return 0;
}
