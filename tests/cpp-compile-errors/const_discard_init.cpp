#include <iostream>
using namespace std;

int main() {
    int n = 1;
    const int *p = &n;
    int *q = p;
    *q = 2;
    cout << n << endl;
    return 0;
}
