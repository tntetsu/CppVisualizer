#include <iostream>
#include <string>
using namespace std;

class Shape {
protected:
    string name;
public:
    Shape(string n) : name(n) {
        cout << "Shape " << kind() << endl;
    }
    virtual ~Shape() {
        cout << "~Shape " << name << endl;
    }
    virtual string kind() const {
        return "shape";
    }
    virtual double area() const = 0;
    void show() const {
        cout << name << " " << kind() << " " << area() << endl;
    }
};

class Rect : public Shape {
    double w;
    double h;
public:
    Rect(string n, double a, double b) : Shape(n), w(a), h(b) {
        cout << "Rect " << kind() << endl;
    }
    ~Rect() {
        cout << "~Rect " << name << endl;
    }
    string kind() const override {
        return "rect";
    }
    double area() const override {
        return w * h;
    }
};

class Square : public Rect {
public:
    Square(string n, double s) : Rect(n, s, s) {}
    string kind() const override {
        return "square(" + Rect::kind() + ")";
    }
};

class Circle : public Shape {
    double r;
public:
    Circle(string n, double x) : Shape(n), r(x) {}
    double area() const override {
        return 3.0 * r * r;
    }
};

void report(const Shape &s) {
    cout << "report " << s.kind() << " " << s.area() << endl;
}

int main() {
    Rect r("r1", 2, 3);
    Square q("q1", 2);
    Circle c("c1", 1);
    r.show();
    q.show();
    c.show();
    report(q);
    Shape *shapes[3] = {&r, &q, &c};
    double total = 0;
    for (int i = 0; i < 3; i++) {
        total += shapes[i]->area();
    }
    cout << total << endl;
    Shape *p = new Square("q2", 3);
    cout << p->kind() << endl;
    delete p;
    Rect copy = q;
    cout << copy.kind() << endl;
    return 0;
}
