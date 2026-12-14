// sort の比べ方の関数の中でスレッドを止める（mutex を待つ）のはまだ（★6。for_each などの関数の中では止められる。ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
#include <chrono>
using namespace std;
mutex m;
int main() {
    vector<int> v = {3, 1, 2};
    thread t([] { lock_guard<mutex> g(m); this_thread::sleep_for(chrono::milliseconds(100)); });
    this_thread::sleep_for(chrono::milliseconds(10));
    sort(v.begin(), v.end(), [](int a, int b) { lock_guard<mutex> g(m); return a < b; });
    t.join();
    cout << v[0] << endl;
    return 0;
}
