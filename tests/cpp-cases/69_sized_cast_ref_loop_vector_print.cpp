// 台帳 XR-070：unsigned( ) の型変換・代入するだけの範囲 for の参照・自分で書いた operator<<(ostream &, const vector<int> &)
#include <iostream>
#include <vector>
using namespace std;

int g(int x) {
    return x + 1;
}

int h(unsigned x) {
    return x * 2;
}

ostream &operator<<(ostream &os, const vector<int> &v) {
    os << "[";
    for (size_t i = 0; i < v.size(); i++) {
        if (i > 0) {
            os << ", ";
        }
        os << v[i];
    }
    os << "]";
    return os;
}

ostream &operator<<(ostream &os, const pair<int, int> &p) {
    os << "(" << p.first << ", " << p.second << ")";
    return os;
}

int main() {
    int y = unsigned(3);
    int z = h(unsigned(g(0)));
    int m = -1;
    unsigned half = unsigned(m) / 2;
    long wide = long(m) * 3;
    cout << y << " " << z << " " << half << " " << wide << " " << short(70000) << endl;

    int a[3];
    int next = 1;
    for (auto &c : a) {
        c = next;
        next = next * 2;
    }
    int grid[2][2];
    for (auto &row : grid) {
        for (auto &c : row) {
            c = 7;
        }
    }
    cout << a[0] + a[1] + a[2] << " " << grid[1][1] << endl;

    vector<int> v = {1, 2, 3};
    pair<int, int> q = {5, 6};
    cout << v << " " << q << endl;
    cerr << v << endl;
    return 0;
}
