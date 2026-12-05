#include <iostream>
using namespace std;

void twice(const int *p) {
    *p = *p * 2;
}

int main() {
    int n = 3;
    twice(&n);
    cout << n << endl;
    return 0;
}
