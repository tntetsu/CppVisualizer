#include <stdlib.h>

int cmp(const void *a, const void *b) {
    return *(const int *)a - *(const int *)b;
}

int main(void) {
    int a[3] = {3, 1, 2};
    qsort(a, 3, cmp);
    return 0;
}
