// スレッドの段階 2（ADR-048 の追記）：future<void> の get は値を返さない
#include <future>
using namespace std;
int main() {
    future<void> f;
    int x = f.get();
    return x;
}
