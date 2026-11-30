#include <iostream>
using namespace std;

class Box {
    int size;
    void grow() {
        size++;
    }
public:
    Box(int s) : size(s) {}
};

int main() {
    Box b(3);
    b.grow();
    return 0;
}
