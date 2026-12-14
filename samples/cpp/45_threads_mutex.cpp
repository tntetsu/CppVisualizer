#include <iostream>
#include <thread>
#include <mutex>
#include <vector>
using namespace std;

mutex m;            // 共有の変数 total を守る鍵
int total = 0;

// それぞれのスレッドが、from から to までの和を total に足す
void addRange(int from, int to) {
    int sum = 0;
    for (int i = from; i <= to; i++) {
        sum += i;
    }
    lock_guard<mutex> guard(m);   // 鍵をかけてから total を書き換える（ブロックの終わりで外れる）
    total += sum;
}

int main() {
    thread a(addRange, 1, 5);     // まだ動かない。main が止まる（join）と動き出す
    thread b(addRange, 6, 10);
    a.join();                     // a が終わるのを待つ
    b.join();
    cout << "total = " << total << endl;
    return 0;
}
