#include <stdio.h>

void setSecond(const int *p) {
    *(p + 1) = 0;
}

int main(void) {
    int a[2] = {1, 2};
    setSecond(a);
    printf("%d\n", a[1]);
    return 0;
}
