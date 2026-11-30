#include <iostream>
using namespace std;

class Shape {
public:
    virtual double area() const = 0;
    virtual ~Shape() {}
};

int main() {
    Shape *p = new Shape();
    delete p;
    return 0;
}
