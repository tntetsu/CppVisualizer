#include <iostream>

int main() {
    int n = 3;
    constexpr int m = n + 1;
    std::cout << m << std::endl;
    return 0;
}
