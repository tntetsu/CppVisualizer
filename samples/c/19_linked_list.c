#include <stdio.h>
#include <stdlib.h>

struct ListNode {
    int value;
    struct ListNode *next;
};

void add(struct ListNode **head, int value) {
    struct ListNode *node = malloc(sizeof(struct ListNode));
    node->value = value;
    node->next = NULL;
    if (*head == NULL) {
        *head = node;
        return;
    }
    struct ListNode *cur = *head;
    while (cur->next != NULL) {
        cur = cur->next;
    }
    cur->next = node;
}

int main(void) {
    struct ListNode *head = NULL;
    add(&head, 1);
    add(&head, 2);
    add(&head, 3);
    for (struct ListNode *cur = head; cur != NULL; cur = cur->next) {
        printf("%d -> ", cur->value);
    }
    printf("NULL\n");
    while (head != NULL) {
        struct ListNode *next = head->next;
        free(head);
        head = next;
    }
    return 0;
}
