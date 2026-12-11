#include <stdio.h>
#include <stdarg.h>
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    short s = va_arg(ap, short);
    va_end(ap);
    return s;
}
int main(void) {
    printf("%d\n", f(1, 3));
    return 0;
}
