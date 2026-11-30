#include <iostream>
using namespace std;

int main() {
    int k = 3;
    auto f = [k](int x) {
        k = x;
    };
    f(1);
    return 0;
}
