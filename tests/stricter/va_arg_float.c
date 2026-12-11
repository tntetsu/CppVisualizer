#include <stdio.h>
#include <stdarg.h>
double f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    float x = va_arg(ap, float);
    va_end(ap);
    return x;
}
int main(void) {
    printf("%f\n", f(1, 1.5f));
    return 0;
}
