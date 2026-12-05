#include <iostream>
using namespace std;

class Grid {
public:
    int nums[2] = {1, 2, 3};
};

int main() {
    Grid g;
    cout << g.nums[0] << endl;
    return 0;
}
