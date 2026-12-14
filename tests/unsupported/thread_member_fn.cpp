// メンバー関数を std::thread に渡すのはまだ（ラムダ式で包めば動く。ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
struct A {
    int n = 0;
    void run() { n++; }
};
int main() {
    A a;
    thread t(&A::run, &a);
    t.join();
    cout << a.n << endl;
    return 0;
}
