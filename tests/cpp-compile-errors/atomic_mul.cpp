// スレッド（ADR-048）：atomic には *= がない
#include <atomic>
using namespace std;

atomic<int> c(1);

int main() {
    c *= 2;
    return 0;
}
