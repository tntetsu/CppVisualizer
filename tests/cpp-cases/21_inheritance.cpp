#include <iostream>
#include <string>
using namespace std;

class Tag {
    string label;
public:
    Tag(string s) : label(s) {
        cout << "Tag " << label << endl;
    }
    ~Tag() {
        cout << "~Tag " << label << endl;
    }
};

class Animal {
protected:
    string name;
    int legs;
public:
    Animal(string n, int l) : name(n), legs(l) {
        cout << "Animal " << name << endl;
    }
    ~Animal() {
        cout << "~Animal " << name << endl;
    }
    string getName() const {
        return name;
    }
    int getLegs() const {
        return legs;
    }
    void describe() const {
        cout << name << " has " << legs << " legs" << endl;
    }
};

class Dog : public Animal {
    Tag tag;
    int tricks;
public:
    Dog(string n, int t) : Animal(n, 4), tag("dog"), tricks(t) {
        cout << "Dog " << name << endl;
    }
    ~Dog() {
        cout << "~Dog " << name << endl;
    }
    int getTricks() const {
        return tricks;
    }
    void learn() {
        tricks++;
        legs = legs + 0;
    }
};

struct Point {
    int x;
    int y;
};

struct Point3 : Point {
    int z;
};

class Counter {
public:
    int count;
    Counter() : count(0) {
        cout << "Counter" << endl;
    }
};

class Clicker : public Counter {
public:
    void click() {
        count++;
    }
};

void show(const Animal &a) {
    cout << a.getName() << " " << a.getLegs() << endl;
}

int total(Point p) {
    return p.x + p.y;
}

int main() {
    Dog d("Rex", 2);
    d.learn();
    d.describe();
    cout << d.getTricks() << endl;
    show(d);
    Animal *p = &d;
    cout << p->getName() << endl;
    Point3 q;
    q.x = 1;
    q.y = 2;
    q.z = 3;
    Point r = q;
    cout << r.x << r.y << " " << total(q) << endl;
    Point *pp = &q;
    pp->x = 10;
    cout << q.x << endl;
    Clicker c;
    c.click();
    c.click();
    cout << c.count << endl;
    Dog *h = new Dog("Pochi", 0);
    h->learn();
    delete h;
    cout << "end" << endl;
    return 0;
}
