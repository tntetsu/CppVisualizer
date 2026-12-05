#include <iostream>
using namespace std;

class C {
public:
    static int n;
    static int f() {
        return this->n;
    }
};
int C::n = 0;

int main() {
    cout << C::f() << endl;
    return 0;
}
