#include <iostream>
#include <vector>
using namespace std;

using Real = double;
using Row = vector<int>;
struct P {
    int x;
    int y;
};
using Q = P;
using PP = P *;

const int N = 3;
constexpr int M = N * 2;
constexpr double PI = 3.5;

constexpr int square(int x) {
    return x * x;
}

class Box {
    static const int CAP = 4;
    int items[CAP];
    int count;
public:
    constexpr static int LIMIT = 9;
    Box() {
        count = 0;
        for (int i = 0; i < CAP; i++) {
            items[i] = 0;
        }
    }
    void add(int v) {
        items[count] = v;
        count++;
    }
    constexpr int last() const {
        return items[count - 1];
    }
};

int kind(int v) {
    switch (v) {
    case N:
        return 1;
    case M:
        return 2;
    }
    return 0;
}

int main() {
    using Int = int;
    constexpr int K = 2;
    Int a[N] = {1, 2, 3};
    int b[M - K];
    b[0] = square(a[2]);
    Real r = PI * 2;
    Row row{4, 5};
    Q q{6, 7};
    PP p = &q;
    p->x = 8;
    Box box;
    box.add(5);
    cout << a[1] << " " << b[0] << " " << r << " " << row[1] << " " << q.x << endl;
    cout << kind(3) << kind(6) << kind(1) << " " << box.last() << " " << Box::LIMIT << endl;
    cout << sizeof(a) << " " << sizeof(b) << endl;
    {
        const int N = 5;
        int c[N];
        c[4] = N;
        cout << sizeof(c) << " " << c[4] << endl;
    }
    int d[N];
    d[0] = 1;
    cout << sizeof(d) << " " << d[0] << endl;
    int bits = 0b1010;
    long big = 1'000'000L;
    cout << bits << " " << big << " " << 0xFF'FF << endl;
    return 0;
}
