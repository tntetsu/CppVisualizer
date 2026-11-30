#include <iostream>
using namespace std;

void show(int x) {
    cout << x << endl;
}

void show(double x) {
    cout << x << endl;
}

int main() {
    long n = 5;
    show(n);
    return 0;
}
