// スレッドの段階 2（ADR-048 の追記）：future は写せない（移すときは std::move）
#include <future>
using namespace std;
int main() {
    promise<int> p;
    future<int> f = p.get_future();
    future<int> g = f;
    return 0;
}
