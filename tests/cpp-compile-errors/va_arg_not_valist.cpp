// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    int x = va_arg(n, int);
    va_end(ap);
    return x;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
