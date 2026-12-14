// mutex には代入できない（ADR-048）
#include <mutex>
using namespace std;
mutex m, n;
int main() {
    m = n;
    return 0;
}
