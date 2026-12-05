#include <stdio.h>

void doubleAll(int *a, int n) {
    for (int i = 0; i < n; i++) {
        a[i] *= 2;
    }
}

int total(const int *a, int n) {
    doubleAll(a, n);
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += a[i];
    }
    return s;
}

int main(void) {
    int a[3] = {1, 2, 3};
    printf("%d\n", total(a, 3));
    return 0;
}
