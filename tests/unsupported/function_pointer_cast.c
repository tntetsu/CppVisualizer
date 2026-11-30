#include <stdio.h>
int add(int a, int b) {
    return a + b;
}
int main(void) {
    void *p = (void *)add;
    int (*f)(int, int) = (int (*)(int, int))p;
    printf("%d %zu\n", f(1, 2), sizeof(int (*)(int)));
    return 0;
}
