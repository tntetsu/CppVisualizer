#include <stdio.h>
struct P { int x; };
int main(void) {
    struct P a = {1};
    struct P *p = &a;
    printf("%d\n", p.x);
    return 0;
}
