#include <iostream>
using namespace std;

int main() {
    int k = 3;
    auto f = [](int x) {
        return x + k;
    };
    cout << f(1) << endl;
    return 0;
}
