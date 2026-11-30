#include <iostream>
using namespace std;

class A {
    int secret;
protected:
    int prot;
public:
    A(int k) : secret(k), prot(k) {}
};

class B : public A {
public:
    B() {}
};

int main() {
    B b;
    return 0;
}
