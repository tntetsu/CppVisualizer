#include <iostream>
#include <vector>
using namespace std;

int main() {
    const vector<int> v = {1, 2, 3};
    for (int &x : v) {
        x *= 2;
    }
    cout << v[0] << endl;
    return 0;
}
