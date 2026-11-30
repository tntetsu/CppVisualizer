#include <iostream>
using namespace std;

int main() {
    int x = 3;
    long big = 10000000000;
    double d = 2.5;
    double third = 1.0 / 3;
    bool b = true;
    char c = 'A';
    unsigned u = 7;
    cout << "x = " << x << ", d = " << d << endl;
    cout << b << ' ' << c << '\n';
    cout << big << " " << third << " " << 1e7 << " " << 0.1 + 0.2 << endl;
    std::cout << x * d << std::endl;
    cout << (x > 2) << " " << false << " " << u << endl;
    char name[10] = "Bob";
    cout << "name: " << name << endl;
    cout << 100.0 << " " << -0.5 << " " << 123456789.0 << endl;
    int i = 0;
    i++;
    cout << i << endl;
    return 0;
}
