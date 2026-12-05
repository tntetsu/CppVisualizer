#include <iostream>
using namespace std;

class C {
public:
    static int n;
};
int C::n = 0;
int C::n = 1;

int main() {
    cout << 1 << endl;
    return 0;
}
