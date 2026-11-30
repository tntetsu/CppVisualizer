#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

struct Desc {
    bool operator()(int a, int b) const {
        return a > b;
    }
};

class ByDistance {
    int center;
public:
    ByDistance(int c) : center(c) {}
    bool operator()(int a, int b) const {
        int da = a > center ? a - center : center - a;
        int db = b > center ? b - center : center - b;
        return da < db;
    }
};

class Counter {
    int count;
public:
    Counter() : count(0) {}
    int operator()() {
        count++;
        return count;
    }
    int operator()(int step) {
        count += step;
        return count;
    }
};

class Add {
    int base;
public:
    Add(int b) : base(b) {}
    int operator()(int x) const {
        return base + x;
    }
};

bool closer(const ByDistance &f, int x, int y) {
    return f(x, y);
}

int main() {
    vector<int> v = {5, 1, 4, 2, 3};
    sort(v.begin(), v.end(), Desc());
    ByDistance near3(3);
    sort(v.begin(), v.end(), near3);
    for (int x : v) {
        cout << x << " ";
    }
    cout << endl;
    Counter c;
    c();
    c();
    int now = c(10);
    Add add5(5);
    int r = add5(now);
    cout << now << " " << r << " " << Add(10)(1) << endl;
    bool b = closer(near3, 1, 4);
    cout << b << endl;
    return 0;
}
