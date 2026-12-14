// スレッドの段階 2（ADR-048 の追記）：2 つの mutex を逆の順に取っても、scoped_lock と std::lock はデッドロックしない
#include <iostream>
#include <thread>
#include <mutex>
#include <vector>
#include <system_error>
using namespace std;

mutex a, b;
int x = 0;
int y = 0;

void ab_order(int n) {
    for (int i = 0; i < n; i++) {
        scoped_lock lk(a, b);
        x++;
        y += 2;
    }
}

void ba_order(int n) {
    for (int i = 0; i < n; i++) {
        scoped_lock lk(b, a);
        y++;
        x += 2;
    }
}

void both() {
    unique_lock<mutex> la(a, defer_lock);
    unique_lock<mutex> lb(b, defer_lock);
    lock(la, lb);
    x += 100;
    y += 100;
}

int main() {
    thread t1(ab_order, 3);
    thread t2(ba_order, 3);
    thread t3 = move(t1);
    vector<thread> ts;
    ts.push_back(move(t2));
    ts.push_back(thread(both));
    cout << t1.joinable() << endl;
    t3.join();
    for (auto &t : ts) {
        t.join();
    }
    cout << x << " " << y << endl;
    try {
        t3.join();
    } catch (const system_error &e) {
        cout << "error: " << e.what() << endl;
    }
    return 0;
}
