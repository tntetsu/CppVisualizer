// スレッドの段階 2（ADR-048 の追記）：std::async に渡した関数と引数の型が合わない
#include <future>
using namespace std;
int twice(int x) {
    return x * 2;
}
int main() {
    auto r = async(twice, "a");
    return 0;
}
