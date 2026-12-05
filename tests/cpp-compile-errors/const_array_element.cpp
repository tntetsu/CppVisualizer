#include <iostream>
using namespace std;

int main() {
    const int a[3] = {1, 2, 3};
    int i = 0;
    a[i + 1] = 5;
    cout << a[1] << endl;
    return 0;
}
