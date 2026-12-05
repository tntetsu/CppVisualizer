#include <iostream>
using namespace std;
template <typename T>
T maxOf(T a, T b) {
    return a > b ? a : b;
}
int main() {
    cout << maxOf(3, 2.5) << endl;
    return 0;
}
