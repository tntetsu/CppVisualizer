#include <stdio.h>
int main(void) {
    int a = 1, b = 2, c = 3;
    if (a < b < c) {
        printf("x\n");
    }
    if (a == b == c) {
        printf("y\n");
    }
    if (a && b || c) {
        printf("z\n");
    }
    return 0;
}
