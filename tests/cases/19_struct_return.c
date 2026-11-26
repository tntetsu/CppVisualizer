#include <stdio.h>

typedef struct {
    int v[3];
    char name[4];
} Box;

Box make(int base) {
    Box b = {{base, base + 1, base + 2}, "bx"};
    return b;
}

int check(int n) {
    if (n > 5) {
        return 1;
    }
}

int main(void) {
    Box b = make(10);
    printf("%d %d %s\n", b.v[0], b.v[2], b.name);
    printf("%d\n", make(3).v[1]);
    check(1);
    char s[sizeof "abc"];
    printf("%zu\n", sizeof s);
    return 0;
}
