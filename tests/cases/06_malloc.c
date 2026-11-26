#include <stdio.h>
#include <stdlib.h>

struct Node {
    int value;
    struct Node *next;
};

struct Node *push(struct Node *head, int v) {
    struct Node *n = malloc(sizeof(struct Node));
    n->value = v;
    n->next = head;
    return n;
}

int main(void) {
    int n = 5;
    int *a = malloc(sizeof(int) * n);
    for (int i = 0; i < n; i++) {
        a[i] = i * i;
    }
    for (int i = 0; i < n; i++) {
        printf("%d ", a[i]);
    }
    printf("\n");
    a = realloc(a, sizeof(int) * 8);
    a[7] = 49;
    printf("%d %d\n", a[4], a[7]);
    free(a);
    int *z = calloc(4, sizeof(int));
    printf("%d %d\n", z[0], z[3]);
    free(z);
    struct Node *head = NULL;
    for (int i = 1; i <= 3; i++) {
        head = push(head, i * 10);
    }
    for (struct Node *p = head; p != NULL; p = p->next) {
        printf("%d -> ", p->value);
    }
    printf("NULL\n");
    while (head != NULL) {
        struct Node *next = head->next;
        free(head);
        head = next;
    }
    return 0;
}
