#include <iostream>
using namespace std;

class C {
public:
    static int n = 1;
};

int main() {
    cout << C::n << endl;
    return 0;
}
