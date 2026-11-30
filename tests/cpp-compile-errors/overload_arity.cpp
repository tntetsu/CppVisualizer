#include <iostream>
using namespace std;

void show(int x) {
    cout << x << endl;
}

void show(double x) {
    cout << x << endl;
}

int main() {
    show(1, 2);
    return 0;
}
