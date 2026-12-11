#include <stdio.h>
#include <stdarg.h>
void say(const char *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    vprintf(fmt, ap);
    va_end(ap);
}
int main(void) {
    say("%d\n", 1);
    return 0;
}
