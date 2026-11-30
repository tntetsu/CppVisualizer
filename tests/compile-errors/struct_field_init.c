#include <stdio.h>

struct S {
    int v = 1;
};

int main(void) {
    struct S s;
    printf("%d\n", s.v);
    return 0;
}
