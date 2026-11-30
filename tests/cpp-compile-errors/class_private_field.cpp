#include <iostream>
using namespace std;

class Box {
private:
    int size;
public:
    Box(int s) : size(s) {}
};

int main() {
    Box b(3);
    cout << b.size << endl;
    return 0;
}
