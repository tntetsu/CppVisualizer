#include <iostream>
using namespace std;

void swap_ints(int &a, int &b) {
    int tmp = a;
    a = b;
    b = tmp;
}

void add_one(int &r) {
    r++;
}

int total(const int &a, const int &b) {
    return a + b;
}

int main() {
    int x = 1;
    int y = 2;
    int &r = x;
    r = 10;
    cout << x << " " << r << endl;
    swap_ints(x, y);
    cout << x << " " << y << endl;
    add_one(x);
    add_one(r);
    cout << x << " " << r << endl;
    int arr[3] = {1, 2, 3};
    int &e = arr[1];
    e = 20;
    add_one(arr[2]);
    cout << arr[0] << " " << arr[1] << " " << arr[2] << endl;
    const int &c = x + 100;
    cout << c << " " << total(x, 5) << endl;
    return 0;
}
