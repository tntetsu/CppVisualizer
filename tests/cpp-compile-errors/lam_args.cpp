#include <iostream>
using namespace std;

int main() {
    int k = 3;
    auto f = [](int x) {
        return x;
    };
    cout << f(1, 2) << endl;
    return 0;
}
