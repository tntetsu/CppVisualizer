// C++ の va_list（ADR-032）
#include <cstdio>
#include <cstdarg>
int f(int n, ...) {
    va_list ap;
    int x = 0;
    va_start(x, n);
    va_end(ap);
    return x;
}
int main(void) {
    printf("%d\n", f(1, 3));
    return 0;
}
