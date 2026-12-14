// スレッドの段階 2（ADR-048 の追記）：notify_all で待っているスレッドをみな起こす。起きて鍵を取り直す順は本物では決まらないので、行を並べ替えて比べる（_anyorder）
#include <iostream>
#include <thread>
#include <mutex>
#include <condition_variable>
#include <vector>
using namespace std;

mutex m;
condition_variable cv;
bool ready = false;
int woke = 0;

void worker(int id) {
    unique_lock<mutex> lk(m);
    cv.wait(lk, [] { return ready; });
    woke++;
    cout << "worker " << id << " woke" << endl;
}

int main() {
    vector<thread> ts;
    for (int i = 0; i < 3; i++) {
        ts.emplace_back(worker, i);
    }
    {
        lock_guard<mutex> lk(m);
        ready = true;
    }
    cv.notify_all();
    for (auto &t : ts) {
        t.join();
    }
    cout << "woke " << woke << endl;
    return 0;
}
