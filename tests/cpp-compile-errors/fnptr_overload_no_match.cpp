#include <iostream>
using namespace std;

int twice(int x) {
    return x * 2;
}

double twice(double x) {
    return x * 2;
}

int main() {
    int (*f)(char) = twice;
    cout << f(3) << endl;
    return 0;
}
