#include <iostream>
using namespace std;
template <typename T>
void show(T *p) {
    cout << *p << endl;
}
int main() {
    show(3);
    return 0;
}
