// スレッドの段階 2（ADR-048 の追記）：promise は写せない
#include <future>
using namespace std;
int main() {
    promise<int> p;
    promise<int> q = p;
    return 0;
}
