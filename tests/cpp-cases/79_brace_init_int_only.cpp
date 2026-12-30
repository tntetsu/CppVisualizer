#include <iostream>
#include <vector>
int main() {
    std::vector<int> v{1, 2, 3};
    std::vector<double> w{0.5, 1.5};
    int total = 0;
    for (int x : v) {
        total += x;
    }
    std::cout << total << " " << w[1] << std::endl;
    return 0;
}
