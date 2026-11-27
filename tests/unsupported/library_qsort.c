#include <stdio.h>
#include <stdlib.h>

int cmp(const void *a, const void *b) {
    return *(const int *)a - *(const int *)b;
}

int main(void) {
    int a[3] = {3, 1, 2};
    qsort(a, 3, sizeof(int), cmp);
    printf("%d %d %d\n", a[0], a[1], a[2]);
    return 0;
}
