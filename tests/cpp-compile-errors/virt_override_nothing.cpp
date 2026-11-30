#include <iostream>
using namespace std;

class Shape {
public:
    virtual double area() const = 0;
    virtual ~Shape() {}
};

class Sq : public Shape {
public:
    double area() const override {
        return 1;
    }
    int sides() override {
        return 4;
    }
};

int main() {
    Sq s;
    cout << s.area() << endl;
    return 0;
}
