#include <stdio.h>

typedef struct {
    int x;
    int y;
} Point;

struct Student {
    char name[16];
    int score;
    double avg;
};

typedef struct {
    Point from;
    Point to;
} Line;

void move(Point *p, int dx) { p->x += dx; }
Point mid(Point a, Point b) {
    Point m = {(a.x + b.x) / 2, (a.y + b.y) / 2};
    return m;
}

int main(void) {
    Point p = {1, 2};
    Point q = p;
    q.x = 10;
    printf("%d %d %d %d\n", p.x, p.y, q.x, q.y);
    move(&p, 5);
    printf("%d\n", p.x);
    Point m = mid(p, q);
    printf("%d %d\n", m.x, m.y);
    struct Student s = {"Taro", 80, 4.5};
    printf("%s %d %.1f\n", s.name, s.score, s.avg);
    printf("%zu %zu %zu\n", sizeof(Point), sizeof(struct Student), sizeof(Line));
    Line l = {{0, 0}, {3, 4}};
    l.to.y = 8;
    printf("%d %d\n", l.from.x, l.to.y);
    Point ps[3] = {{1, 1}, {2, 4}, {3, 9}};
    int t = 0;
    for (int i = 0; i < 3; i++) t += ps[i].y;
    printf("%d\n", t);
    Point *pp = &ps[1];
    pp->y = 100;
    printf("%d %d\n", ps[1].y, (*pp).x);
    Point d = {.y = 7};
    printf("%d %d\n", d.x, d.y);
    return 0;
}
