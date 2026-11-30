#include <stdio.h>
#include <stdlib.h>

typedef struct {
    char name[8];
    int score;
} Student;

// qsort に渡す比べ方の関数：a が先なら負、b が先なら正、同じなら 0 を返す
int by_score_desc(const void *a, const void *b) {
    const Student *p = a;
    const Student *q = b;
    return q->score - p->score;
}

int by_value(const void *a, const void *b) {
    int x = *(const int *)a;
    int y = *(const int *)b;
    return x - y;
}

int main(void) {
    Student students[] = {{"Alice", 82}, {"Bob", 95}, {"Carol", 78}, {"Dave", 88}};
    int n = sizeof students / sizeof students[0];
    qsort(students, n, sizeof(Student), by_score_desc);
    for (int i = 0; i < n; i++) {
        printf("%s %d\n", students[i].name, students[i].score);
    }
    int a[] = {42, 7, 19, 3, 25};
    int m = sizeof a / sizeof a[0];
    int (*cmp)(const void *, const void *) = by_value;
    qsort(a, m, sizeof(int), cmp);
    int key = 19;
    int *found = bsearch(&key, a, m, sizeof(int), cmp);
    if (found != NULL) {
        printf("%d is a[%d]\n", key, (int)(found - a));
    }
    return 0;
}
