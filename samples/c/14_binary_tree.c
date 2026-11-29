#include <stdio.h>
#include <stdlib.h>
#include <stdbool.h>

typedef struct Node {
    int value;
    struct Node *left;
    struct Node *right;
} Node;

Node *insert(Node *tree, int value) {
    if (tree == NULL) {
        Node *n = malloc(sizeof(Node));
        n->value = value;
        n->left = NULL;
        n->right = NULL;
        return n;
    }
    if (value < tree->value) {
        tree->left = insert(tree->left, value);
    } else {
        tree->right = insert(tree->right, value);
    }
    return tree;
}

bool search(Node *tree, int value) {
    if (tree == NULL) {
        return false;
    }
    if (tree->value == value) {
        return true;
    }
    if (value < tree->value) {
        return search(tree->left, value);
    }
    return search(tree->right, value);
}

void free_tree(Node *tree) {
    if (tree == NULL) {
        return;
    }
    free_tree(tree->left);
    free_tree(tree->right);
    free(tree);
}

int main(void) {
    Node *tree = NULL;
    int values[] = {5, 3, 8, 1, 4};
    for (int i = 0; i < 5; i++) {
        tree = insert(tree, values[i]);
    }
    printf("%d\n", search(tree, 4));
    free_tree(tree);
    return 0;
}
