#include <iostream>
using namespace std;

class C {
public:
private:
    static int n;
};
int C::n = 0;

int main() {
    cout << C::n << endl;
    return 0;
}
