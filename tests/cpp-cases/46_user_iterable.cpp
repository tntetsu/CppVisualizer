// 自分のクラスを範囲 for で回す（ADR-039）：begin()・end() を書いたクラス。イテレーターはクラスの中のクラス・ポインタ・vector のイテレーター。
// 単項の operator*・operator->、auto の戻り値
#include <iostream>
#include <vector>
#include <string>
using namespace std;
struct Point {
    int x;
    int y;
};
class Range {
    int lo;
    int hi;
public:
    Range(int a, int b) : lo(a), hi(b) {}
    struct Iter {
        int cur;
        int operator*() const {
            return cur;
        }
        Iter &operator++() {
            ++cur;
            return *this;
        }
        bool operator!=(const Iter &o) const {
            return cur != o.cur;
        }
    };
    Iter begin() const {
        return Iter{lo};
    }
    Iter end() const {
        return Iter{hi};
    }
};
class List {
    struct Node {
        int value;
        Node *next;
    };
    Node *head = nullptr;
    Node *tail = nullptr;
public:
    class Iterator {
        Node *cur;
    public:
        Iterator(Node *n) : cur(n) {}
        int &operator*() const {
            return cur->value;
        }
        Iterator &operator++() {
            cur = cur->next;
            return *this;
        }
        bool operator!=(const Iterator &o) const {
            return cur != o.cur;
        }
    };
    void push(int v) {
        Node *n = new Node{v, nullptr};
        if (tail) {
            tail->next = n;
        } else {
            head = n;
        }
        tail = n;
    }
    Iterator begin() const {
        return Iterator(head);
    }
    Iterator end() const {
        return Iterator(nullptr);
    }
    ~List() {
        while (head) {
            Node *n = head->next;
            delete head;
            head = n;
        }
    }
};
class Bag {
    int data[4] = {3, 1, 4, 1};
    int n = 4;
public:
    int *begin() {
        return data;
    }
    int *end() {
        return data + n;
    }
};
class Team {
    vector<string> names;
public:
    void add(const string &s) {
        names.push_back(s);
    }
    auto begin() const {
        return names.begin();
    }
    auto end() const {
        return names.end();
    }
};
class Path {
    Point pts[2];
public:
    Path() {
        pts[0] = Point{1, 2};
        pts[1] = Point{3, 4};
    }
    struct It {
        Point *p;
        Point &operator*() const {
            return *p;
        }
        Point *operator->() const {
            return p;
        }
        It &operator++() {
            ++p;
            return *this;
        }
        bool operator!=(const It &o) const {
            return p != o.p;
        }
    };
    It begin() {
        return It{pts};
    }
    It end() {
        return It{pts + 2};
    }
};
auto twice(int x) {
    return x * 2;
}
int main() {
    int sum = 0;
    for (int x : Range(1, 5)) {
        sum += x;
    }
    const Range r(2, 4);
    for (auto x : r) {
        sum += twice(x);
    }
    cout << sum << endl;
    List xs;
    xs.push(3);
    xs.push(1);
    xs.push(4);
    for (int &x : xs) {
        x *= 10;
    }
    for (int x : xs) {
        if (x == 10) {
            continue;
        }
        cout << x << " ";
    }
    cout << endl;
    List::Iterator it = xs.begin();
    ++it;
    cout << *it << endl;
    Bag b;
    for (int &x : b) {
        x += 1;
    }
    for (int x : b) {
        if (x == 5) {
            break;
        }
        cout << x << " ";
    }
    cout << endl;
    Team t;
    t.add("ann");
    t.add("bob");
    for (const string &s : t) {
        cout << s << " ";
    }
    cout << endl;
    Path path;
    for (auto &[x, y] : path) {
        x += y;
    }
    Path::It p = path.begin();
    p->y = 9;
    ++p;
    cout << path.begin()->x << " " << path.begin()->y << " " << (*p).x << endl;
    return 0;
}
