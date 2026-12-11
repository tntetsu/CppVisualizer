#include <stdio.h>
#include <stdarg.h>
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    void *q = (void *)&ap;
    printf("%d\n", q != NULL);
    va_end(ap);
    return n;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
