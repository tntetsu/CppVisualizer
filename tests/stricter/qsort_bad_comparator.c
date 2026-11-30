#include <stdio.h>
#include <stdlib.h>

int cmp(const int *a, const int *b) {
    return *a - *b;
}

int main(void) {
    int a[3] = {3, 1, 2};
    qsort(a, 3, sizeof(int), cmp);
    printf("%d\n", a[0]);
    return 0;
}
