#include <iostream>
using namespace std;

int main() {
    int a = 5;
    int b = 6;
    int c = 7;
    cin >> a;
    cin >> b;
    cin >> c;
    cout << a << " " << b << " " << c << endl;
    if (cin) {
        cout << "ok" << endl;
    } else {
        cout << "failed" << endl;
    }
    return 0;
}
