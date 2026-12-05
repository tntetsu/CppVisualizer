#include <iostream>
#include <vector>
using namespace std;

int main() {
    const vector<int> v = {1, 2, 3};
    int i = 1;
    v.at(i + 1) = 0;
    cout << v.back() << endl;
    return 0;
}
