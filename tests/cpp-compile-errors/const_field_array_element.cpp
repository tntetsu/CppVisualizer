#include <iostream>
using namespace std;

struct Box {
    int id;
    int sizes[2];
};

int main() {
    const Box b = {1, {2, 3}};
    b.sizes[1] = 5;
    cout << b.sizes[1] << endl;
    return 0;
}
