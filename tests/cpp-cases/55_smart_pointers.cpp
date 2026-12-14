// スマートポインタ（unique_ptr・shared_ptr・weak_ptr）と std::move（ADR-046）
#include <iostream>
#include <memory>
#include <vector>
#include <string>
using namespace std;
struct Item {
    int id;
    Item(int i) : id(i) {
        cout << "make " << id << endl;
    }
    ~Item() {
        cout << "free " << id << endl;
    }
};
struct Node {
    int v;
    unique_ptr<Node> next;
};
struct Shape {
    virtual ~Shape() {
        cout << "~Shape" << endl;
    }
    virtual int area() const = 0;
};
struct Square : Shape {
    int a;
    Square(int x) : a(x) {}
    ~Square() {
        cout << "~Square" << endl;
    }
    int area() const override {
        return a * a;
    }
};
unique_ptr<Item> create(int id) {
    auto p = make_unique<Item>(id);
    return p;
}
int consume(unique_ptr<Item> p) {
    return p->id * 10;
}
int peek(const unique_ptr<Item> &p) {
    return p->id;
}
int main() {
    unique_ptr<int> n = make_unique<int>(5);
    *n += 1;
    cout << *n << endl;
    unique_ptr<Item> a = create(1);
    unique_ptr<Item> b = move(a);
    cout << (a == nullptr) << " " << peek(b) << endl;
    int r = consume(move(b));
    cout << r << " " << (b ? 1 : 0) << endl;
    unique_ptr<Item> c(new Item(2));
    c.reset(new Item(3));
    Item *raw = c.release();
    cout << raw->id << endl;
    delete raw;
    unique_ptr<Node> head;
    for (int i = 1; i <= 3; i++) {
        auto t = make_unique<Node>();
        t->v = i;
        t->next = move(head);
        head = move(t);
    }
    int sum = 0;
    for (Node *p = head.get(); p != nullptr; p = p->next.get()) {
        sum += p->v;
    }
    cout << sum << endl;
    head.reset();
    vector<unique_ptr<Shape>> shapes;
    shapes.push_back(make_unique<Square>(3));
    shapes.push_back(make_unique<Square>(4));
    int total = 0;
    for (const auto &s : shapes) {
        total += s->area();
    }
    cout << total << endl;
    shapes.pop_back();
    shared_ptr<Item> s1 = make_shared<Item>(4);
    shared_ptr<Item> s2 = s1;
    weak_ptr<Item> w = s1;
    cout << s1.use_count() << " " << w.expired() << endl;
    {
        shared_ptr<Item> s3 = w.lock();
        cout << s3.use_count() << endl;
    }
    s1.reset();
    cout << s2.use_count() << endl;
    s2 = nullptr;
    cout << w.expired() << " " << (w.lock() == nullptr) << endl;
    shared_ptr<Item> s4 = create(5);
    vector<shared_ptr<Item>> group;
    group.push_back(s4);
    group.push_back(s4);
    cout << s4.use_count() << endl;
    for (auto g : group) {
        cout << g.use_count() << " ";
    }
    cout << s4.use_count() << endl;
    cout << make_unique<Item>(6)->id << endl;
    group.clear();
    string x = "abc";
    string y = move(x);
    vector<int> v1 = {1, 2};
    vector<int> v2 = move(v1);
    cout << y << " " << x.size() << " " << v2.size() << " " << v1.size() << endl;
    return 0;
}
