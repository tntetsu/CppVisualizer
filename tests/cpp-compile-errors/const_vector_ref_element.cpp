#include <iostream>
#include <vector>
using namespace std;

void clearFirst(const vector<int> &v) {
    v[0] = 0;
}

int main() {
    vector<int> v = {5, 6};
    clearFirst(v);
    cout << v[0] << endl;
    return 0;
}
