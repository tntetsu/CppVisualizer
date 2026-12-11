#include <stdio.h>
#include <stdarg.h>
int first(va_list ap) {
    return va_arg(ap, int);
}
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int x = first(ap);
    va_end(ap);
    return x;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
