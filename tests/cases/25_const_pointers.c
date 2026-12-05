#include <stdio.h>
#include <string.h>

struct Point {
    int x;
    int y;
};

struct Item {
    const char *name;
    int price;
};

int sum(const int *a, int n) {
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += a[i];
    }
    return s;
}

int length(const struct Point *p) {
    return p->x * p->x + p->y * p->y;
}

int countChar(const char *s, char c) {
    int n = 0;
    while (*s != '\0') {
        if (*s == c) {
            n++;
        }
        s++;
    }
    return n;
}

int main(void) {
    int a[4] = {3, 1, 4, 1};
    const int *p = a;
    p = p + 2;
    printf("%d %d %d\n", sum(a, 4), *p, p[1]);
    struct Point pt = {3, 4};
    printf("%d\n", length(&pt));
    const char *word = "banana";
    printf("%d %d\n", countChar(word, 'a'), (int)strlen(word));
    word = "apple";
    printf("%s\n", word);
    struct Item it = {"pen", 100};
    it.name = "ink";
    it.price = 120;
    printf("%s %d\n", it.name, it.price);
    int *const q = &a[0];
    *q = 9;
    printf("%d\n", a[0]);
    char buf[8];
    strcpy(buf, word);
    const char *other = buf;
    const char *same = word;
    printf("%s %d %d\n", other, strcmp(same, other), (int)strlen(other));
    int *back = (int *)p;
    printf("%d\n", *back);
    return 0;
}
