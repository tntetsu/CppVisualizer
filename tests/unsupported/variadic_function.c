#include <stdio.h>
int sum(int n, ...) {
    return n;
}
int main(void) {
    printf("%d\n", sum(1, 2, 3));
    return 0;
}
