// スレッドの段階 2（ADR-048 の追記）：condition_variable は写せない
#include <condition_variable>
using namespace std;
condition_variable cv;
int main() {
    condition_variable c2 = cv;
    return 0;
}
