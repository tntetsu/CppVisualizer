#include <stdio.h>

void swap(int *p, int *q) {
    int tmp = *p;
    *p = *q;
    *q = tmp;
}

int main(void) {
    int x = 3;
    int y = 7;
    int *px = &x;
    swap(px, &y);
    printf("x = %d, y = %d\n", x, y);
    int a[4] = {10, 20, 30, 40};
    int *p = a;
    p = p + 2;
    *p = 99;
    printf("a[2] = %d\n", a[2]);
    return 0;
}
