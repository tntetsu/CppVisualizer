#include <stdio.h>

int main(void) {
    int a[3] = {1, 2, 3};
    int *p = a;
    int *q = p * 2;
    printf("%d\n", *q);
    return 0;
}
