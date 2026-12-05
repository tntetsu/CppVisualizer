#include <iostream>
using namespace std;

void fill(const double *a, int n) {
    for (int i = 0; i < n; i++) {
        a[i] = 0.5;
    }
}

int main() {
    double a[2];
    fill(a, 2);
    cout << a[0] << endl;
    return 0;
}
