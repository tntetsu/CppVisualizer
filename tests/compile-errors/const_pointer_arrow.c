#include <stdio.h>

struct Point {
    int x;
    int y;
};

void moveRight(const struct Point *p) {
    p->x += 1;
}

int main(void) {
    struct Point pt = {1, 2};
    moveRight(&pt);
    printf("%d\n", pt.x);
    return 0;
}
