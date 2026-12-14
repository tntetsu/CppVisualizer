// スレッドの段階 2（ADR-048 の追記）：中身の空の scoped_lock<>（何も lock しない）はまだ
#include <mutex>
using namespace std;
int main() {
    scoped_lock<> lk;
    (void)lk;
    return 0;
}
