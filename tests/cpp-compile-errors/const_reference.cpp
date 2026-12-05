#include <iostream>
using namespace std;

void reset(const int &r) {
    r = 0;
}

int main() {
    int n = 3;
    reset(n);
    cout << n << endl;
    return 0;
}
