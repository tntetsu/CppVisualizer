#include <stdio.h>

/* ブロックの
   コメント */
#define N 3
#define SIZE (N * 2 + 1)

enum Level { LOW = 1, MID = LOW * 10, HIGH = -(MID + 5), TOP = MID > 5 ? 100 : 200, BIT = ~0 & 7 };

typedef struct Node Node;
struct Node {
    int v;
    Node *next;
};

int main(void) {
    int a[SIZE];
    int b[] = {[2] = 5, [4] = 9};
    int c[sizeof(int) * 2];
    printf("%zu %zu %zu\n", sizeof a / sizeof a[0], sizeof b / sizeof b[0], sizeof c / sizeof c[0]);
    printf("%d %d %d\n", b[0], b[2], b[4]);
    printf("%d %d %d %d %d\n", LOW, MID, HIGH, TOP, BIT);
    printf("%x %d %o\n", 0xFFu, 0x1f, 017);
    printf("%s\n", "abc" "def" /* 間 */ "ghi");
    printf("%d %d %d\n", '\x41', '\101', '\n');
    printf("%zu %zu\n", sizeof(int[3]), sizeof(char *[4]));
    Node n1 = {1, 0};
    Node n2 = {2, &n1};
    printf("%d\n", n2.next->v);
    int k = 2;
    switch (k) {
        case 'a' - 96:
            printf("one\n");
            break;
        case N - 1:
            printf("two\n");
            break;
    }
    int e = 1e1 > 9.5;
    printf("%d %.1f\n", e, .5 + 2.);
    return 0;
}
