#include <stdio.h>
enum Kind { LOW, HIGH };
struct R { int n; const char *s; };
struct P { int x; int y; };
struct L { struct P a; struct P b; int tag[2]; };
struct W { char name[4]; int k; };
int main(void) {
    struct R r[] = { 1, "M", 2, "D", HIGH, "H" };
    int m[2][2] = {1, 2, 3, 4};
    int m3[][3] = {1, 2, 3, 4, 5};
    struct L l = {1, 2, 3, 4, 5, 6};
    struct L l2 = {{1, 2}, 3, 4, 5};
    struct P ps[3] = {1, 2, 3};
    struct W w[2] = {"ab", 1, "cd", -2};
    struct P one = {7, 8};
    struct P copies[2] = {one, {9, 10}};
    printf("%zu %d%s %d%s\n", sizeof r / sizeof r[0], r[1].n, r[1].s, r[2].n, r[2].s);
    printf("%d %d %zu %d %d\n", m[1][0], m[1][1], sizeof m3 / sizeof m3[0], m3[1][1], m3[1][2]);
    printf("%d %d %d %d %d %d\n", l.a.x, l.a.y, l.b.x, l.b.y, l.tag[0], l.tag[1]);
    printf("%d %d %d %d %d %d\n", l2.a.x, l2.a.y, l2.b.x, l2.b.y, l2.tag[0], l2.tag[1]);
    printf("%d %d %d %d\n", ps[0].y, ps[1].x, ps[1].y, ps[2].x);
    printf("%s %d %s %d %d %d\n", w[0].name, w[0].k, w[1].name, w[1].k, copies[0].x, copies[1].y);
    return 0;
}
