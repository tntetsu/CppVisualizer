#include <iostream>
using namespace std;

int *largest(const int *a, int n) {
    const int *best = a;
    for (int i = 1; i < n; i++) {
        if (a[i] > *best) {
            best = a + i;
        }
    }
    return best;
}

int main() {
    int a[3] = {4, 9, 2};
    cout << *largest(a, 3) << endl;
    return 0;
}
