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
    int get() {
        return secret;
    }
};

int main() {
    B b;
    cout << b.get() << endl;
    return 0;
}
