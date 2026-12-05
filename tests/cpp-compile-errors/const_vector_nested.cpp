#include <iostream>
#include <vector>
using namespace std;

int main() {
    const vector<vector<int>> grid = {{1, 2}, {3, 4}};
    grid[1][0] = 9;
    cout << grid[1][0] << endl;
    return 0;
}
