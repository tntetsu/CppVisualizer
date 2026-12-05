#include <iostream>
#include <string>
using namespace std;

class Base {
public:
    Base(string t) : tag(t) {
    }
    Base(const Base &o) : tag(o.tag) {
        cout << "Base copy " << tag << endl;
    }
    string tag;
};

class Derived : public Base {
public:
    Derived() : Base("d") {
    }
    int k = 1;
};

class Named : public Base {
public:
    Named() : Base("b") {
    }
    Named(const Named &o) : Base(o), name(o.name + "'") {
        cout << "Named copy " << name << endl;
    }
    string name = "n";
};

class Vec {
public:
    Vec(int a) : x(a) {
    }
    Vec(const Vec &o) : x(o.x) {
        cout << "Vec copy " << x << endl;
    }
    Vec operator+(Vec o) const {
        return Vec(x + o.x);
    }
    int sum(Vec o) const {
        return x + o.x;
    }
    int x;
};

class Pair {
public:
    Pair() : first(1), second(2) {
    }
    Vec first;
    Vec second;
    string label = "p";
};

class Life {
public:
    Life(int v) : id(v) {
    }
    Life(const Life &o) : id(o.id * 10) {
        cout << "Life copy " << id << endl;
    }
    ~Life() {
        cout << "Life bye " << id << endl;
    }
    int id;
};

Life pass(Life l) {
    return l;
}

int main() {
    Derived d1;
    Derived d2 = d1;
    cout << d2.tag << " " << d2.k << endl;
    Named n1;
    Named n2(n1);
    cout << n2.name << endl;
    Vec a(1);
    Vec b(2);
    Vec c = a + b;
    cout << c.x << " " << a.sum(b) << endl;
    Life l1(3);
    Life l2 = pass(l1);
    cout << l2.id << endl;
    Vec arr[2] = {a, b};
    cout << arr[1].x << endl;
    Pair p1;
    Pair p2 = p1;
    cout << p2.second.x << p2.label << endl;
    return 0;
}
