#include <stdio.h>
#include <stdarg.h>
int f(int n, ...) {
    va_list ap;
    double d = 1.0;
    va_start(ap, n);
    va_end(d);
    return n;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
