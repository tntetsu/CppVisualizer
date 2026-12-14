// スレッド（ADR-048）：sleep_for に数をそのまま渡す（時間の型にする）
#include <thread>
using namespace std;

int main() {
    this_thread::sleep_for(100);
    return 0;
}
