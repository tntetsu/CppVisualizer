#include <iostream>
using namespace std;
template <typename T>
T twice(T x) {
    return x * 2;
}
int main() {
    cout << twice<int, int>(3) << endl;
    return 0;
}
