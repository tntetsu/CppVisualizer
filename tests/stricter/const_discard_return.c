#include <stdio.h>

char *firstChar(const char *s) {
    return s;
}

int main(void) {
    printf("%c\n", *firstChar("hi"));
    return 0;
}
