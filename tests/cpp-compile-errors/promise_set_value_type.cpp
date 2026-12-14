// スレッドの段階 2（ADR-048 の追記）：promise<int> の set_value に文字列は渡せない
#include <future>
using namespace std;
int main() {
    promise<int> p;
    p.set_value("a");
    return 0;
}
