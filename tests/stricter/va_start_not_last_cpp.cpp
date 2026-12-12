// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
int f(int a, int b, ...) {
    va_list ap;
    va_start(ap, a);
    int x = va_arg(ap, int);
    va_end(ap);
    return x;
}
int main(void) {
    printf("%d\n", f(1, 2, 3));
    return 0;
}
