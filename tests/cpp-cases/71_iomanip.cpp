// <iomanip> の操作子（ADR-052）：setw は次の 1 回だけ、setfill・setprecision・fixed は続く
#include <iostream>
#include <iomanip>
#include <string>
using namespace std;

void row(const string &name, int count, double price) {
    cout << left << setw(8) << name;
    cout << right << setw(4) << count;
    cout << setw(9) << price << endl;
}

int main() {
    int n = 42;
    double pi = 3.14159265;
    cout << setw(6) << n << "|" << n << "|" << endl;
    cout << setfill('*') << setw(6) << n << "|" << setw(6) << n << "|" << endl;
    cout << setfill(' ');
    cout << pi << " " << setprecision(3) << pi << " " << pi << endl;
    cout << fixed << setprecision(2) << pi << " " << 2.5 << " " << 100.0 << endl;
    cout << scientific << pi << " " << 12345.678 << endl;
    cout << defaultfloat << setprecision(6) << pi << " " << 1e10 << " " << 0.5 << endl;
    cout << fixed << setprecision(2);
    row("apple", 3, 1.5);
    row("melon", 12, 398.0);
    cout << defaultfloat << setprecision(6);
    cout << hex << 255 << " " << n << " " << dec << n << " " << oct << 8 << dec << endl;
    cout << showbase << hex << 255 << " " << uppercase << 255 << " " << oct << 8 << dec << endl;
    cout << noshowbase << nouppercase;
    cout << boolalpha << true << " " << (n > 50) << " " << noboolalpha << true << endl;
    cout << showpos << n << " " << 1.5 << " " << 0 << noshowpos << " " << n << endl;
    cout << showpoint << 2.0 << " " << noshowpoint << 2.0 << endl;
    cout << setfill('0') << setw(5) << -n << " " << internal << setw(5) << -n << endl;
    cout << setfill('.') << left << setw(6) << "ab" << right << setw(6) << "cd" << endl;
    cout << setw(3) << "long text" << setw(4) << 'c' << setw(5) << string("s") << endl;
    cout << setfill(' ');
    cout.precision(4);
    cout << pi << " " << cout.precision() << endl;
    cout.width(7);
    cout << n << n << endl;
    cout.fill('#');
    cout << setw(5) << 7 << endl;
    cerr << setw(4) << n << endl;
    cout << setw(4) << n << flush << endl;
    return 0;
}
