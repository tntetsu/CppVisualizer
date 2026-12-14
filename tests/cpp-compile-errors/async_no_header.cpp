// スレッドの段階 2（ADR-048 の追記）：std::async は <future> にある
#include <iostream>
#include <thread>
int one() {
    return 1;
}
int main() {
    auto f = std::async(one);
    std::cout << f.get() << std::endl;
    return 0;
}
