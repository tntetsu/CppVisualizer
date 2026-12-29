/* 台帳 XR-070：%.*s は精度の数までしか読まない・型と同じ名前の局所変数・添字の引数の多い printf */
#include <stdio.h>
#include <string.h>

typedef struct n {
    int v;
    struct n *next;
} *node;

int total(node node) {
    int t = 0;
    while (node) {
        t += node->v;
        node = node->next;
    }
    return t;
}

int main(void) {
    char p[2] = {'a', 'b'};
    printf("%.*s|%.2s|%4.1s|\n", 2, p, p, p);
    char word[3] = {'x', 'y', 'z'};
    char copy[4];
    strncpy(copy, word, 3);
    copy[3] = '\0';
    int same = strncmp(word, "xyq", 2);
    printf("%s %d\n", copy, same);

    struct n second = {2, NULL};
    struct n first = {1, &second};
    int sum = 0;
    {
        node node = &first;
        node->v = 10;
        sum = total(node);
    }
    node head = &first;
    printf("%d %d\n", sum, head->v);

    int s[3] = {7, 8, 9};
    const char *c = "%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d\n";
    printf(c, s[0], s[1], s[2], s[0], s[1], s[2], s[0], s[1], s[2], s[0], s[1], s[2], s[0], s[1], s[2], s[0], s[1], s[2], s[0], s[1]);
    sum = sum + 1;
    printf(c, s[2], s[1], s[0], s[2], s[1], s[0], s[2], s[1], s[0], s[2], s[1], s[0], s[2], s[1], s[0], s[2], s[1], s[0], s[2], s[1]);
    return sum;
}
