#include <iostream>
using namespace std;
template <typename T>
class Box {
public:
    T value;
};
int main() {
    Box b;
    b.value = 1;
    cout << b.value << endl;
    return 0;
}
