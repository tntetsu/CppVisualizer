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
    B() : A(1) {}
};

int main() {
    B b;
    cout << b.prot << endl;
    return 0;
}
