#include <stdio.h>

int main(void) {
    int n = 1;
    const int *p = &n;
    int *q = p;
    *q = 2;
    printf("%d\n", n);
    return 0;
}
