// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
int f(int n, ...) {
    va_list ap;
    va_start(ap, n);
    char c = va_arg(ap, char);
    va_end(ap);
    return c;
}
int main(void) {
    printf("%d\n", f(1, 'a'));
    return 0;
}
