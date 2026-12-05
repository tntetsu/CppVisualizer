#include <stdio.h>

int twice(const int n) {
    n = n * 2;
    return n;
}

int main(void) {
    printf("%d\n", twice(3));
    return 0;
}
