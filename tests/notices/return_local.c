#include <stdio.h>
int *f(void) {
    int x = 1;
    return &x;
}
int *g(void) {
    int a[3] = {0};
    return a;
}
int *h(void) {
    static int s = 1;
    return &s;
}
int main(void) {
    printf("%d\n", *h());
    return 0;
}
