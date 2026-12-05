#include <stdio.h>

int main(void) {
    const char *s = "hello";
    s[0] = 'H';
    printf("%s\n", s);
    return 0;
}
