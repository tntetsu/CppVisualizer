#include <iostream>
using namespace std;

int main() {
    int k = 3;
    auto f = [](int x) {
        if (x > 0) {
            return 1;
        }
        return 2.5;
    };
    cout << f(1) << endl;
    return 0;
}
