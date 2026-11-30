#include <iostream>
#include <string>
using namespace std;

struct Point {
    int x;
    int y;
};

int main() {
    int a[5] = {3, 1, 4, 1, 5};
    int total = 0;
    for (int v : a) {
        total += v;
    }
    cout << total << endl;
    for (int &v : a) {
        v *= 2;
    }
    for (auto v : a) {
        cout << v << " ";
    }
    cout << endl;
    string s = "hello";
    int vowels = 0;
    for (char c : s) {
        if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') {
            vowels++;
        }
    }
    cout << vowels << endl;
    for (auto &c : s) {
        c = c - 32;
    }
    cout << s << endl;
    Point ps[2] = {{1, 2}, {3, 4}};
    for (const auto &p : ps) {
        cout << p.x + p.y << endl;
    }
    for (double d : a) {
        cout << d / 4 << " ";
        if (d > 5) {
            break;
        }
    }
    cout << endl;
    auto n = 10;
    auto half = n / 4.0;
    auto name = s;
    cout << n << " " << half << " " << name << endl;
    return 0;
}
