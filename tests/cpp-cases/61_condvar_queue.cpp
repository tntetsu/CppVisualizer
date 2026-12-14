// スレッドの段階 2（ADR-048 の追記）：condition_variable で、生産者が入れたものを消費者が取り出す
#include <iostream>
#include <thread>
#include <mutex>
#include <condition_variable>
#include <queue>
using namespace std;

mutex m;
condition_variable cv;
queue<int> q;
bool done = false;

void producer(int n) {
    for (int i = 1; i <= n; i++) {
        {
            lock_guard<mutex> lk(m);
            q.push(i * 10);
        }
        cv.notify_one();
    }
    {
        lock_guard<mutex> lk(m);
        done = true;
    }
    cv.notify_one();
}

void consumer() {
    int total = 0;
    while (true) {
        unique_lock<mutex> lk(m);
        cv.wait(lk, [] { return !q.empty() || done; });
        if (q.empty()) {
            break;
        }
        int x = q.front();
        q.pop();
        lk.unlock();
        total += x;
        cout << "got " << x << endl;
    }
    cout << "total " << total << endl;
}

int main() {
    thread c(consumer);
    thread p(producer, 4);
    p.join();
    c.join();
    return 0;
}
