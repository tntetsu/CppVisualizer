#include <iostream>
using namespace std;

class Box {
    int size;
public:
    Box() : size(0) {}
};

void Box::grow() {
    size++;
}

int main() {
    return 0;
}
