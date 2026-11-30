#include <iostream>
using namespace std;

void inc(int &r) {
    r++;
}

int main() {
    int x = 1;
    inc(x + 1);
    cout << x << endl;
    return 0;
}
