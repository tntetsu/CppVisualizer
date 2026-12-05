#include <stdio.h>

int main(void) {
    int a = 1, b = 2;
    int *const p = &a;
    *p = 10;
    p = &b;
    printf("%d %d\n", a, *p);
    return 0;
}
