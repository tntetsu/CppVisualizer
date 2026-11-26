#include <stdio.h>
struct P { int x; int y; };
int main(void) {
    struct P p = {1, 2};
    printf("%d\n", p.z);
    return 0;
}
