// スレッド（ADR-048）：mutex・lock_guard・unique_lock・atomic で守った数え上げ（どの順に動いても、結果は同じ）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
using namespace std;

int guarded = 0;
long sum = 0;
mutex m;
atomic<int> hits(0);
atomic<long> total{0};

void work(int id) {
    for (int i = 0; i < 3; i++) {
        lock_guard<mutex> g(m);
        guarded++;
    }
    {
        unique_lock<mutex> lk(m);
        sum += id;
        lk.unlock();
        lk.lock();
        sum += 10;
    }
    hits++;
    hits += 2;
    total.fetch_add(id);
    total.fetch_sub(1);
}

int main() {
    vector<thread> ts;
    for (int i = 1; i <= 4; i++) {
        ts.emplace_back(work, i);
    }
    for (auto &t : ts) {
        t.join();
    }
    m.lock();
    cout << guarded << " " << sum << endl;
    m.unlock();
    if (m.try_lock()) {
        cout << "locked" << endl;
        m.unlock();
    }
    int h = hits;
    cout << h << " " << hits.load() << " " << total << endl;
    hits.store(5);
    int old = hits.exchange(9);
    cout << old << " " << hits << endl;
    atomic<bool> done(false);
    done = true;
    cout << done << endl;
    return 0;
}
