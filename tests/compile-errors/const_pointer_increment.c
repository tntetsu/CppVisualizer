#include <stdio.h>

void count(const int *c) {
    (*c)++;
}

int main(void) {
    int n = 0;
    count(&n);
    printf("%d\n", n);
    return 0;
}
