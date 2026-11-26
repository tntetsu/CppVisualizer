#include <stdio.h>

void swap(int *p, int *q) {
    int t = *p;
    *p = *q;
    *q = t;
}

int sum(int *a, int n) {
    int s = 0;
    for (int i = 0; i < n; i++) s += *(a + i);
    return s;
}

int main(void) {
    int x = 3, y = 7;
    swap(&x, &y);
    printf("%d %d\n", x, y);
    int a[5] = {10, 20, 30, 40, 50};
    int *p = a;
    printf("%d %d %d\n", *p, *(p + 2), p[4]);
    p++;
    printf("%d\n", *p);
    int *q = &a[4];
    printf("%ld\n", q - p);
    printf("%d\n", sum(a, 5));
    *p++ = 99;
    printf("%d %d %d\n", a[1], *p, a[2]);
    int **pp = &p;
    **pp = 77;
    printf("%d\n", a[2]);
    int *r = NULL;
    if (r == NULL) printf("null\n");
    if (!r) printf("still null\n");
    for (int *e = a; e < a + 5; e++) printf("%d ", *e);
    printf("\n");
    return 0;
}
