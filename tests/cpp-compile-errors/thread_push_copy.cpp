// スレッド（ADR-048）：vector<thread> に変数のスレッドを push_back する（写せない）
#include <thread>
#include <vector>
using namespace std;

void work() {}

int main() {
    vector<thread> ts;
    thread t(work);
    ts.push_back(t);
    t.join();
    return 0;
}
