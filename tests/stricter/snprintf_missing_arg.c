#include <stdio.h>
int main(void) {
    char buf[4];
    snprintf(buf, sizeof buf, "%s %d", "x");
    return 0;
}
