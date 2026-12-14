// スレッド（ADR-048）：#include <thread> を書かずに std::thread を使う
#include <iostream>

void work() {}

int main() {
    std::thread t(work);
    t.join();
    return 0;
}
