// thread・async に、関数へのポインタの変数と &関数 を渡す（前はエンジンの誤りで落ちた。HAR-044）
#include <iostream>
#include <thread>
#include <future>
using namespace std;

int total = 0;

void addTo(int n) {
    total += n;
}

int twice(int n) {
    return n * 2;
}

int main() {
    void (*fp)(int) = addTo;
    thread t(fp, 5);
    t.join();
    thread u(&addTo, 7);
    u.join();
    int (*gp)(int) = twice;
    future<int> f = async(gp, 21);
    cout << total << " " << f.get() << endl;
    return 0;
}
