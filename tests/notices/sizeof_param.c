#include <stdio.h>
int count(int a[]) {
    return sizeof(a) / sizeof(a[0]);
}
int count2(int *a) {
    return sizeof(a);
}
int main(void) {
    int a[4] = {0};
    printf("%d\n", count(a) + count2(a));
    return 0;
}
