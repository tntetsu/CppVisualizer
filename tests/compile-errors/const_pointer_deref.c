#include <stdio.h>

void reset(const int *p) {
    *p = 0;
}

int main(void) {
    int n = 5;
    reset(&n);
    printf("%d\n", n);
    return 0;
}
