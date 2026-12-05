#include <stdio.h>
#include <string.h>

int main(void) {
    const char *msg = "hello";
    char buf[8] = "bye";
    strcpy(msg, buf);
    printf("%s\n", msg);
    return 0;
}
