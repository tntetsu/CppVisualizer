// スレッド（ADR-048）：lock_guard には unlock がない（unique_lock を使う）
#include <mutex>
using namespace std;

mutex m;

int main() {
    lock_guard<mutex> g(m);
    g.unlock();
    return 0;
}
