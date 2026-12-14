// スレッドの段階 2（ADR-048 の追記）：condition_variable の wait に mutex をそのまま渡すことはできない
#include <mutex>
#include <condition_variable>
using namespace std;
mutex m;
condition_variable cv;
int main() {
    cv.wait(m);
    return 0;
}
