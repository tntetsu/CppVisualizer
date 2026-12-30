#include <stdio.h>
int main(void) {
    int add(int a, int b) { return a + b; }
    printf("%d\n", add(1, 2));
    return 0;
}
