#include <iostream>

int f(int a) {
    return a;
}

int main() {
    constexpr int m = f(2);
    std::cout << m << std::endl;
    return 0;
}
