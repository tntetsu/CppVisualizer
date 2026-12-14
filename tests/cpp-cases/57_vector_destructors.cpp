// デストラクタを書いたクラスの vector・deque（ADR-047）：要素のデストラクタを、本物と同じ時点・同じ順に呼ぶ
#include <iostream>
#include <vector>
#include <deque>
#include <queue>
#include <stack>
using namespace std;

struct Item {
    int id;
    Item() : id(0) {
        cout << "make 0" << endl;
    }
    Item(int i) : id(i) {
        cout << "make " << id << endl;
    }
    ~Item() {
        cout << "free " << id << endl;
    }
};

struct Shelf {
    vector<Item> items;
    int count = 0;
};

Shelf fill(int id) {
    Shelf s;
    s.items.emplace_back(id);
    return s;
}

vector<Item> pack(int n) {
    vector<Item> r;
    r.reserve(n);
    for (int i = 1; i <= n; i++) {
        r.emplace_back(i * 10);
    }
    return r;
}

int total(vector<Item> v) {
    int s = 0;
    for (const Item &x : v) {
        s += x.id;
    }
    return s;
}

int main() {
    vector<Item> v;
    v.push_back(Item(1));
    v.push_back(Item(2));
    v.emplace_back(3);
    cout << "size " << v.size() << endl;
    v.pop_back();
    v.reserve(8);
    v.reserve(2);
    v.insert(v.begin(), Item(4));
    Item extra(5);
    v.insert(v.begin() + 1, extra);
    v.erase(v.begin());
    v.resize(5);
    v.resize(2);
    v.resize(3, Item(6));
    v.pop_back();
    vector<Item> w(3);
    w = v;
    w.clear();
    for (Item x : v) {
        cout << "loop " << x.id << endl;
    }
    vector<Item> p = pack(2);
    int s = total(p);
    cout << "total " << s << endl;
    p = pack(1);
    cout << pack(1).size() << endl;
    {
        Shelf shelf;
        shelf.items.emplace_back(7);
        shelf = fill(14);
        vector<Shelf> shelves(1);
        shelves[0].items.emplace_back(15);
        shelves.push_back(fill(16));
        vector<Item> keep(p);
    }
    deque<Item> q;
    q.emplace_back(8);
    q.emplace_back(9);
    q.emplace_back(10);
    q.emplace_front(13);
    q.erase(q.begin() + 1);
    q.erase(q.begin() + 1);
    q.pop_front();
    queue<Item> line;
    line.push(Item(11));
    line.pop();
    stack<Item> pile;
    pile.push(Item(12));
    cout << "end" << endl;
    return 0;
}
