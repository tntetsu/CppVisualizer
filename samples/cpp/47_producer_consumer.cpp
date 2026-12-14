#include <iostream>
#include <thread>
#include <mutex>
#include <condition_variable>
#include <queue>
using namespace std;

mutex m;                  // q と done を守る鍵
condition_variable cv;    // 「q に何か入った」と知らせる合図
queue<int> q;
bool done = false;

// 作る側：1〜3 を q に入れて、そのたびに合図する
void producer() {
    for (int i = 1; i <= 3; i++) {
        {
            lock_guard<mutex> guard(m);
            q.push(i);
        }
        cv.notify_one();          // 待っている consumer を 1 つ起こす
    }
    {
        lock_guard<mutex> guard(m);
        done = true;
    }
    cv.notify_one();
}

// 使う側：q が空のあいだは待つ（wait は鍵を外して眠り、起きたら鍵をかけ直す）
void consumer() {
    while (true) {
        unique_lock<mutex> lock(m);
        cv.wait(lock, [] { return !q.empty() || done; });   // 条件が真になるまで待つ
        if (q.empty()) {
            break;                // もう来ない
        }
        int x = q.front();
        q.pop();
        lock.unlock();
        cout << "got " << x << endl;
    }
}

int main() {
    thread c(consumer);
    thread p(producer);
    p.join();
    c.join();
    cout << "done" << endl;
    return 0;
}
