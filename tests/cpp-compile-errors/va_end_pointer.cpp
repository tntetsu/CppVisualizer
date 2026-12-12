// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
int f(int n, ...) {
    va_list ap;
    int *q = &n;
    va_start(ap, n);
    va_end(q);
    return n;
}
int main(void) {
    printf("%d\n", f(1, 3));
    return 0;
}
