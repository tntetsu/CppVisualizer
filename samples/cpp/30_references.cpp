#include <iostream>
using namespace std;

void swap_values(int &a, int &b) {
    int tmp = a;
    a = b;
    b = tmp;
}

int main() {
    int x = 3;
    int y = 7;
    int &r = x;   // r は x の別の名前
    r = 5;
    swap_values(x, y);
    cout << "x = " << x << ", y = " << y << endl;
    int a[4] = {10, 20, 30, 40};
    int *p = a;
    p = p + 2;
    *p = 99;
    cout << "a[2] = " << a[2] << endl;
    return 0;
}
