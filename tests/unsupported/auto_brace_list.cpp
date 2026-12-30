#include <iostream>
int main() {
    auto v = {1, 2, 3};
    for (int x : v) std::cout << x;
    std::cout << std::endl;
    return 0;
}
