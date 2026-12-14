// std::this_thread は <thread> だけにある（<mutex> にはない。ADR-048）
#include <mutex>
int main() {
    std::this_thread::sleep_for(std::chrono::milliseconds(1));
    return 0;
}
