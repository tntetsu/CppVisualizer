#include <stdio.h>
#include <stdarg.h>
struct P {
    int x;
};
int f(int n, ...) {
    return n;
}
int main(void) {
    struct P p = {1};
    printf("%d\n", f(1, p));
    return 0;
}
