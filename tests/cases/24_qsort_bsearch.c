#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct Small {
    int id;
    int score;
};

struct Big {
    char name[32];
    int score;
};

int calls = 0;

int cmp_int(const void *a, const void *b) {
    int x = *(const int *)a;
    int y = *(const int *)b;
    calls++;
    return (x > y) - (x < y);
}

int cmp_desc(const void *a, const void *b) {
    return *(const int *)b - *(const int *)a;
}

int cmp_small(const void *a, const void *b) {
    const struct Small *p = a;
    const struct Small *q = b;
    return p->score - q->score;
}

int cmp_big(const void *a, const void *b) {
    const struct Big *p = a;
    const struct Big *q = b;
    return strcmp(p->name, q->name);
}

int main(void) {
    int a[8] = {5, 3, 8, 1, 9, 2, 7, 4};
    qsort(a, 8, sizeof(int), cmp_int);
    for (int i = 0; i < 8; i++) {
        printf("%d ", a[i]);
    }
    printf("calls=%d\n", calls);
    int key = 7;
    int *found = bsearch(&key, a, 8, sizeof(int), cmp_int);
    printf("%d\n", found != NULL ? (int)(found - a) : -1);
    key = 6;
    found = bsearch(&key, a, 8, sizeof(int), cmp_int);
    printf("%d\n", found == NULL);
    qsort(a, 8, sizeof a[0], cmp_desc);
    printf("%d %d\n", a[0], a[7]);
    struct Small s[4] = {{1, 70}, {2, 50}, {3, 70}, {4, 60}};
    qsort(s, 4, sizeof(struct Small), cmp_small);
    for (int i = 0; i < 4; i++) {
        printf("%d:%d ", s[i].id, s[i].score);
    }
    printf("\n");
    struct Big b[3] = {{"carol", 3}, {"alice", 1}, {"bob", 2}};
    qsort(b, 3, sizeof(struct Big), cmp_big);
    for (int i = 0; i < 3; i++) {
        printf("%s ", b[i].name);
    }
    printf("\n");
    int *d = malloc(sizeof(int) * 5);
    for (int i = 0; i < 5; i++) {
        d[i] = (i * 7) % 5;
    }
    qsort(d, 5, sizeof(int), cmp_int);
    printf("%d %d %d\n", d[0], d[4], calls);
    free(d);
    return 0;
}
