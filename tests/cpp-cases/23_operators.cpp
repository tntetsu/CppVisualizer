#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;

struct Vec {
    int x;
    int y;
    Vec operator+(const Vec &o) const {
        Vec r = {x + o.x, y + o.y};
        return r;
    }
    Vec operator-() const {
        Vec r = {-x, -y};
        return r;
    }
    bool operator==(const Vec &o) const {
        return x == o.x && y == o.y;
    }
    void operator+=(const Vec &o) {
        x += o.x;
        y += o.y;
    }
};

Vec operator*(int k, const Vec &v) {
    Vec r = {k * v.x, k * v.y};
    return r;
}

bool operator<(const Vec &a, const Vec &b) {
    return a.x < b.x;
}

ostream &operator<<(ostream &os, const Vec &v) {
    os << "(" << v.x << ", " << v.y << ")";
    return os;
}

struct Student {
    string name;
    int score;
    bool operator<(const Student &o) const {
        return score < o.score;
    }
};

struct P {
    int v;
};

bool operator<(const P &a, const P &b) {
    return a.v > b.v;
}

int main() {
    Vec a = {1, 2};
    Vec b = {3, 4};
    Vec c = a + b;
    Vec d = -c;
    Vec e = 2 * a;
    a += b;
    cout << c << " " << d << " " << e << " " << a << endl;
    cout << (a == c) << (a < b) << (b < a) << endl;
    vector<Student> s = {{"a", 3}, {"b", 1}, {"c", 2}, {"d", 5}, {"e", 4}};
    sort(s.begin(), s.end());
    for (const Student &x : s) {
        cout << x.name;
    }
    cout << endl;
    P ps[4] = {{2}, {9}, {4}, {7}};
    sort(ps, ps + 4);
    cout << ps[0].v << ps[3].v << endl;
    return 0;
}
