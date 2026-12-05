#include <iostream>
using namespace std;
template <typename T>
T zero() {
    return 0;
}
int main() {
    cout << zero() << endl;
    return 0;
}
