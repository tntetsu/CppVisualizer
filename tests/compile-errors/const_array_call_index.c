#include <stdio.h>

int first(void) {
    return 0;
}

int main(void) {
    const int a[2] = {1, 2};
    a[first()] = 5;
    printf("%d\n", a[0]);
    return 0;
}
