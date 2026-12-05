#include <iostream>
using namespace std;

class C {
public:
    int g() {
        return 1;
    }
    static int f() {
        return g();
    }
};

int main() {
    cout << C::f() << endl;
    return 0;
}
