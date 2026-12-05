#include <iostream>
using namespace std;

class C {
public:
    static int n;
    int k;
    static int f() {
        return k;
    }
};
int C::n = 0;

int main() {
    cout << C::f() << endl;
    return 0;
}
