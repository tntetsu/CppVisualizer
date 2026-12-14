// scoped_lock はまだ（段階 1 は lock_guard・unique_lock。前は「型 scoped_lock が見つかりません」だった。ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
mutex m;
int main() {
    scoped_lock lk(m);
    cout << "ok" << endl;
    return 0;
}
