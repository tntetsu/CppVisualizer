#include <stdio.h>

int main(void) {
    const int a[3] = {1, 2, 3};
    int i = 0;
    a[i + 1]++;
    printf("%d\n", a[1]);
    return 0;
}
