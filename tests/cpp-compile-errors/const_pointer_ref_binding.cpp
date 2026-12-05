#include <iostream>
using namespace std;

int main() {
    int n = 1;
    const int *p = &n;
    int &r = *p;
    r = 2;
    cout << n << endl;
    return 0;
}
