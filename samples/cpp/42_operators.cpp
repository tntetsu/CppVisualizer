#include <iostream>
#include <vector>
#include <string>
#include <algorithm>
using namespace std;

// 2 次元のベクトル：演算子の多重定義で、+ や == を書けるようにする
struct Vec {
    int x;
    int y;
    Vec operator+(const Vec &o) const {
        Vec r = {x + o.x, y + o.y};
        return r;
    }
    bool operator==(const Vec &o) const {
        return x == o.x && y == o.y;
    }
};

// cout << v と書けるようにする
ostream &operator<<(ostream &os, const Vec &v) {
    os << "(" << v.x << ", " << v.y << ")";
    return os;
}

struct Item {
    string name;
    int price;
    // sort で並べる順（値段の安い順）
    bool operator<(const Item &o) const {
        return price < o.price;
    }
};

int main() {
    Vec a = {1, 2};
    Vec b = {3, 4};
    Vec c = a + b;
    cout << a << " + " << b << " = " << c << endl;
    Vec d = {4, 6};
    cout << (c == d) << endl;
    vector<Item> items = {{"pen", 120}, {"book", 980}, {"eraser", 80}};
    sort(items.begin(), items.end());
    for (const Item &it : items) {
        cout << it.name << " " << it.price << endl;
    }
    return 0;
}
