#include <iostream>
#include <string>
using namespace std;

class Noisy {
public:
    Noisy() {
        cout << "noisy ctor" << endl;
    }
    ~Noisy() {
        cout << "noisy dtor" << endl;
    }
};

struct Wrapper {
    Noisy inner;
    int n;
};

struct Outer {
    Wrapper w;
};

struct Point {
    int x;
    int y;
    int dist2() const {
        return x * x + y * y;
    }
};

class Person {
    string name;
    string note;
    int age;
public:
    Person(string n, int a) : name(n), age(a) {}
    string describe() const {
        return name + "(" + to_string(age) + ")" + note;
    }
};

int power(int b, int e = 2) {
    int r = 1;
    for (int i = 0; i < e; i++) {
        r *= b;
    }
    return r;
}

int main() {
    int x(3);
    int y{4};
    Point q{x, y};
    cout << q.dist2() << " " << Point{1, 2}.dist2() << endl;
    cout << power(3) << " " << power(2, 5) << endl;
    Person p("Ken", 20);
    cout << p.describe() << endl;
    {
        Wrapper w;
        w.n = 1;
        Outer o;
    }
    cout << "end " << sizeof(Noisy) << " " << sizeof(Wrapper) << endl;
    return 0;
}
