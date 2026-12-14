// スレッドの段階 2（ADR-048 の追記）：scoped_lock には mutex の変数を渡す
#include <mutex>
using namespace std;
mutex a;
int main() {
    scoped_lock lk(a, 3);
    return 0;
}
