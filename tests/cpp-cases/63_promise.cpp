// スレッドの段階 2（ADR-048 の追記）：promise で別のスレッドから値を渡す。値を入れずに壊れた promise は future_error
#include <iostream>
#include <thread>
#include <future>
#include <string>
using namespace std;

void make(promise<string> p, int n) {
    string s = "";
    for (int i = 0; i < n; i++) {
        s += "ab";
    }
    p.set_value(s);
}

void forget(promise<int> p) {
    cout << "forgot to set" << endl;
}

int main() {
    promise<int> p;
    future<int> f = p.get_future();
    thread t([&p] {
        p.set_value(42);
    });
    cout << f.get() << endl;
    t.join();

    promise<string> ps;
    auto fs = ps.get_future();
    thread t2(make, move(ps), 3);
    string r = fs.get();
    cout << r << endl;
    t2.join();

    promise<int> p3;
    auto f3 = p3.get_future();
    thread t3(forget, move(p3));
    t3.join();
    try {
        f3.get();
    } catch (const future_error &e) {
        cout << e.what() << endl;
    }
    return 0;
}
