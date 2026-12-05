#include <iostream>
#include <vector>
using namespace std;

int main() {
    const vector<int> v = {3, 1, 2};
    for (int i = 0; i < 3; i++) {
        v[i] = v[i] * 2;
    }
    cout << v[0] << endl;
    return 0;
}
