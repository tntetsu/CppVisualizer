// thread の std::move はまだ（ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
void w() {}
int main() {
    thread t(w);
    thread u = move(t);
    u.join();
    cout << "ok" << endl;
    return 0;
}
