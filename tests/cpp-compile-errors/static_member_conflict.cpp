#include <iostream>
using namespace std;

class C {
public:
    static int n;
};
double C::n = 0;

int main() {
    cout << 1 << endl;
    return 0;
}
