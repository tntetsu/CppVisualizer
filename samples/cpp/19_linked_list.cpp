#include <iostream>
using namespace std;

struct ListNode {
    int value;
    ListNode *next;
};

void add(ListNode *&head, int value) {
    ListNode *node = new ListNode{value, nullptr};
    if (head == nullptr) {
        head = node;
        return;
    }
    ListNode *cur = head;
    while (cur->next != nullptr) {
        cur = cur->next;
    }
    cur->next = node;
}

int main() {
    ListNode *head = nullptr;
    add(head, 1);
    add(head, 2);
    add(head, 3);
    for (ListNode *cur = head; cur != nullptr; cur = cur->next) {
        cout << cur->value << " -> ";
    }
    cout << "nullptr" << endl;
    while (head != nullptr) {
        ListNode *next = head->next;
        delete head;
        head = next;
    }
    return 0;
}
