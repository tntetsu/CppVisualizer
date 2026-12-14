// スレッドの段階 2（ADR-048 の追記）：future にないメソッド
#include <future>
using namespace std;
int main() {
    future<int> f;
    f.foo();
    return 0;
}
