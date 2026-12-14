// スレッド（ADR-048）：sleep_for と mutex で守った出力。どの行がどの順に出るかは本物では決まらないので、行を並べ替えて比べる（_anyorder）
#include <iostream>
#include <thread>
#include <mutex>
#include <chrono>
using namespace std;
using namespace std::chrono;

mutex out;

void say(int id, int ms) {
    this_thread::sleep_for(milliseconds(ms));
    lock_guard<mutex> g(out);
    cout << "thread " << id << " after " << ms << " ms" << endl;
}

int main() {
    thread a(say, 1, 30);
    thread b(say, 2, 10);
    thread c([] {
        this_thread::sleep_for(20ms);
        lock_guard<mutex> g(out);
        cout << "lambda" << endl;
    });
    this_thread::sleep_for(std::chrono::seconds(0));
    a.join();
    b.join();
    c.join();
    cout << "done" << endl;
    return 0;
}
