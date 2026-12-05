#include <stdio.h>

int main(void) {
    const char *names[2] = {"Ann", "Bob"};
    char *first;
    first = names[0];
    printf("%s\n", first);
    return 0;
}
