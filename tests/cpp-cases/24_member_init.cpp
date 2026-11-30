#include <iostream>
#include <string>
using namespace std;

class Tag {
    string label;
public:
    Tag(string s) : label(s) {
        cout << "Tag " << label << endl;
    }
};

class Counter {
    int count = 10;
    int step{2};
    string name = "c";
    Tag tag{"t"};
public:
    Counter() {}
    Counter(int c) : count(c) {}
    void tick() {
        count += step;
    }
    int get() const {
        return count;
    }
    string getName() const {
        return name;
    }
};

struct Point {
    int x = 1;
    int y = 2;
};

int main() {
    Counter a;
    Counter b(100);
    a.tick();
    b.tick();
    cout << a.get() << " " << b.get() << " " << a.getName() << endl;
    Point p;
    p.y = 5;
    cout << p.x << p.y << endl;
    // { } で一部だけ・空の { } で初期化（書かなかったフィールドはメンバーの初期値）
    Point q = {7};
    Point r{};
    int k{};
    Point *h = new Point;
    cout << q.x << q.y << r.x << r.y << k << h->x << endl;
    delete h;
    // 初期化つきのキャプチャ（[m = k + 1]）
    int base = 1;
    auto f = [m = base + 1, &base](int x) {
        base += x;
        return m * x;
    };
    base = 10;
    int v = f(3);
    cout << v << " " << base << endl;
    return 0;
}
