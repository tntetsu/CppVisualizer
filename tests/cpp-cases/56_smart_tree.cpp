// unique_ptr の木・連結のスタックと、string・vector を指すスマートポインタ（ADR-046）
#include <iostream>
#include <memory>
#include <string>
#include <vector>
using namespace std;
struct Node {
    int key;
    unique_ptr<Node> left;
    unique_ptr<Node> right;
    Node(int k) : key(k), left(nullptr) {}
};
void insert(unique_ptr<Node> &t, int k) {
    if (!t) {
        t = make_unique<Node>(k);
        return;
    }
    if (k < t->key) {
        insert(t->left, k);
    } else {
        insert(t->right, k);
    }
}
void print(const unique_ptr<Node> &t) {
    if (!t) {
        return;
    }
    print(t->left);
    cout << t->key << " ";
    print(t->right);
}
int height(const Node *t) {
    if (t == nullptr) {
        return 0;
    }
    int a = height(t->left.get());
    int b = height(t->right.get());
    return 1 + max(a, b);
}
class Stack {
    unique_ptr<Node> top;
public:
    void push(int k) {
        auto n = make_unique<Node>(k);
        n->left = std::move(top);
        top = std::move(n);
    }
    int pop() {
        int k = top->key;
        top = std::move(top->left);
        return k;
    }
    bool empty() const {
        return top == nullptr;
    }
};
int main() {
    unique_ptr<Node> root;
    int ks[] = {5, 3, 8, 1, 4, 9};
    for (int k : ks) {
        insert(root, k);
    }
    print(root);
    cout << endl;
    cout << height(root.get()) << endl;
    Stack s;
    s.push(1);
    s.push(2);
    s.push(3);
    while (!s.empty()) {
        cout << s.pop();
    }
    cout << endl;
    shared_ptr<string> name = make_shared<string>("ann");
    *name += "a";
    cout << *name << " " << name->size() << endl;
    auto nums = make_unique<vector<int>>();
    nums->push_back(4);
    nums->push_back(6);
    cout << nums->size() << " " << (*nums)[1] << endl;
    return 0;
}
