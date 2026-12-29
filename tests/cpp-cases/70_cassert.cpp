// assert（ADR-051）：<cassert>。bool・ポインタ・クラスの operator bool・スマートポインタを条件にできる
#include <cassert>
#include <iostream>
#include <memory>
#include <vector>
using namespace std;

class Stack {
    vector<int> items;

public:
    void push(int x) {
        items.push_back(x);
    }
    int pop() {
        assert(!items.empty());
        int x = items.back();
        items.pop_back();
        return x;
    }
    explicit operator bool() const {
        return !items.empty();
    }
};

int main() {
    Stack s;
    s.push(3);
    s.push(4);
    assert(s);
    int top = s.pop();
    bool ok = top == 4;
    assert(ok);
    unique_ptr<int> u = make_unique<int>(7);
    assert(u);
    int *raw = u.get();
    assert(raw != nullptr && *raw == 7);
    cout << top << " " << s.pop() << " " << *u << endl;
    return 0;
}
