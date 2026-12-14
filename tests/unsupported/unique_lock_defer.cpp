// unique_lock の 2 つ目の引数（defer_lock など）はまだ（ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
mutex m;
int main() {
    unique_lock<mutex> lk(m, defer_lock);
    lk.lock();
    cout << "ok" << endl;
    return 0;
}
