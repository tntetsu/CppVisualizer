#include <stdio.h>
#include <stdarg.h>
int f(...) {
    return 0;
}
int main(void) {
    printf("%d\n", f(1, 2));
    return 0;
}
