#include <stdio.h>

void shift(const int *a, int n) {
    for (int i = 0; i + 1 < n; i++) {
        a[i + 1] = a[i];
    }
}

int main(void) {
    int a[3] = {1, 2, 3};
    shift(a, 3);
    printf("%d\n", a[2]);
    return 0;
}
