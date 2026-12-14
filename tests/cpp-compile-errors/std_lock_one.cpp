// スレッドの段階 2（ADR-048 の追記）：std::lock には 2 つ以上の mutex を渡す
#include <mutex>
using namespace std;
mutex a;
int main() {
    lock(a);
    return 0;
}
