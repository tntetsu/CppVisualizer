#include <stdio.h>

struct Point {
    int x;
    int y;
};

int main(void) {
    const struct Point p = {1, 2};
    p.x = 5;
    printf("%d\n", p.x);
    return 0;
}
