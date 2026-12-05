#include <iostream>
using namespace std;

class C {
public:
    static const double d = 1.5;
};

int main() {
    cout << C::d << endl;
    return 0;
}
