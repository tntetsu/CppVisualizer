// スレッド（ADR-048）：std::thread は写せない
#include <iostream>
#include <thread>
using namespace std;

void work() {}

int main() {
    thread t(work);
    thread u = t;
    t.join();
    return 0;
}
