// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
int f(int n, ...) {
    va_list ap, bp;
    va_start(ap, n);
    bp = ap;
    va_end(ap);
    return n;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
