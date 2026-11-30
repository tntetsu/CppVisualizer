#include <iostream>
using namespace std;

struct Node {
    int value;
    Node *left;
    Node *right;
    Node(int v) : value(v), left(nullptr), right(nullptr) {}
};

Node *insert(Node *tree, int value) {
    if (tree == nullptr) {
        return new Node(value);
    }
    if (value < tree->value) {
        tree->left = insert(tree->left, value);
    } else {
        tree->right = insert(tree->right, value);
    }
    return tree;
}

bool search(Node *tree, int value) {
    if (tree == nullptr) {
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
    if (tree == nullptr) {
        return;
    }
    free_tree(tree->left);
    free_tree(tree->right);
    delete tree;
}

int main() {
    Node *tree = nullptr;
    int values[] = {5, 3, 8, 1, 4};
    for (int v : values) {
        tree = insert(tree, v);
    }
    cout << search(tree, 4) << endl;
    free_tree(tree);
    return 0;
}
