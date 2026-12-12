// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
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
