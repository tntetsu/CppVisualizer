#include <stdio.h>
#include <stdarg.h>
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    va_list bp = ap;
    va_end(ap);
    return n;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
