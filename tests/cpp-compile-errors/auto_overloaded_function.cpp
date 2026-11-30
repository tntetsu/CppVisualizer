#include <iostream>
using namespace std;
int t(int x) {
    return x;
}
double t(double x) {
    return x;
}
int main() {
    auto f = t;
    cout << f(1) << endl;
    return 0;
}
