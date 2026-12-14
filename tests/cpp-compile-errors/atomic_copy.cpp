// スレッド（ADR-048）：atomic は写せない
#include <atomic>
using namespace std;

atomic<int> c(1);

int main() {
    atomic<int> d = c;
    return 0;
}
