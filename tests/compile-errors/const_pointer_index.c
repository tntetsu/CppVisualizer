#include <stdio.h>

void clear(const int *a, int n) {
    for (int i = 0; i < n; i++) {
        a[i] = 0;
    }
}

int main(void) {
    int a[3] = {1, 2, 3};
    clear(a, 3);
    printf("%d\n", a[0]);
    return 0;
}
