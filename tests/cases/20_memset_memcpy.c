#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct Point {
    int x;
    double y;
    char tag;
};

int main(void) {
    int a[5];
    memset(a, 0, sizeof(a));
    printf("%d %d %d\n", a[0], a[2], a[4]);
    memset(a, -1, sizeof(a));
    printf("%d %d\n", a[0], a[4]);
    memset(a, 1, 2 * sizeof(int));
    printf("%d %d %d\n", a[0], a[1], a[2]);
    unsigned char u[4];
    memset(u, 200, sizeof(u));
    printf("%d %d\n", u[0], u[3]);
    char s[8];
    memset(s, 'x', 7);
    s[7] = '\0';
    printf("%s\n", s);
    double d[3];
    memset(d, 0, sizeof(d));
    printf("%g %g\n", d[0], d[2]);
    int b[5] = {1, 2, 3, 4, 5};
    memcpy(a, b, sizeof(b));
    printf("%d %d %d\n", a[0], a[2], a[4]);
    memmove(b + 1, b, 3 * sizeof(int));
    printf("%d %d %d %d %d\n", b[0], b[1], b[2], b[3], b[4]);
    memmove(b, b + 2, 3 * sizeof(int));
    printf("%d %d %d %d %d\n", b[0], b[1], b[2], b[3], b[4]);
    struct Point p = {3, 1.5, 'p'};
    struct Point q;
    memcpy(&q, &p, sizeof(p));
    printf("%d %g %c\n", q.x, q.y, q.tag);
    memset(&q, 0, sizeof(q));
    printf("%d %g %d\n", q.x, q.y, q.tag);
    int *h = malloc(4 * sizeof(int));
    memset(h, 0, 4 * sizeof(int));
    h[1] = 7;
    int *g = malloc(4 * sizeof(int));
    memcpy(g, h, 4 * sizeof(int));
    printf("%d %d\n", g[1], g[3]);
    int *r = memset(h, 0, sizeof(int));
    printf("%d\n", r == h);
    char name[16];
    memcpy(name, "hello", 6);
    printf("%s %zu\n", name, strlen(name));
    int x = 5;
    int y;
    memcpy(&y, &x, sizeof(int));
    printf("%d\n", y);
    free(h);
    free(g);
    return 0;
}
