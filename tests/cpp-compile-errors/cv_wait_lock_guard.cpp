// スレッドの段階 2（ADR-048 の追記）：condition_variable の wait には unique_lock を渡す（lock_guard では待てない）
#include <mutex>
#include <condition_variable>
using namespace std;
mutex m;
condition_variable cv;
int main() {
    lock_guard<mutex> lk(m);
    cv.wait(lk);
    return 0;
}
