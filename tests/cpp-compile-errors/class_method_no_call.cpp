#include <iostream>
using namespace std;

class Box {
public:
    int size;
    int get() {
        return size;
    }
};

int main() {
    Box b;
    b.size = 1;
    cout << b.get << endl;
    return 0;
}
