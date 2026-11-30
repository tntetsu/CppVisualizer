#include <iostream>
#include <vector>
using namespace std;

int &first(vector<int> &v) {
    return v[0];
}

int &larger(int &a, int &b) {
    if (a > b) {
        return a;
    }
    return b;
}

class Vec {
    int x;
    int y;
public:
    Vec(int a, int b) : x(a), y(b) {}
    Vec &operator+=(const Vec &o) {
        x += o.x;
        y += o.y;
        return *this;
    }
    Vec &operator=(const Vec &o) {
        cout << "assign" << endl;
        x = o.x;
        y = o.y;
        return *this;
    }
    int &operator[](int i) {
        if (i == 0) {
            return x;
        }
        return y;
    }
    Vec &operator++() {
        x++;
        y++;
        return *this;
    }
    Vec operator++(int) {
        Vec old = *this;
        x++;
        y++;
        return old;
    }
    int getX() const {
        return x;
    }
};

int main() {
    vector<int> v = {1, 2, 3};
    first(v) = 10;
    first(v) += 5;
    int a = 3;
    int b = 7;
    larger(a, b) = 0;
    int &r = larger(a, b);
    r = 100;
    cout << v[0] << " " << a << " " << b << endl;
    Vec p(1, 2);
    Vec q(10, 20);
    p += q;
    (p += q) += q;
    p[1] = 99;
    cout << p[0] << " " << p[1] << endl;
    Vec s(0, 0);
    s = p;
    ++s;
    Vec t = s++;
    cout << s.getX() << " " << t.getX() << endl;
    return 0;
}
