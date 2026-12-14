// スレッド（ADR-048）：mutex は写せない
#include <mutex>
using namespace std;

mutex m;

int main() {
    mutex n = m;
    return 0;
}
