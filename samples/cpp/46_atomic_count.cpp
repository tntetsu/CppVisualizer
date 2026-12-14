#include <iostream>
#include <thread>
#include <atomic>
#include <vector>
using namespace std;

atomic<int> counter(0);   // 同時に ++ しても数え落とさない（int にすると「データ競合」で止まる）

void countUp(int n) {
    for (int i = 0; i < n; i++) {
        counter++;
    }
}

int main() {
    vector<thread> workers;
    for (int k = 0; k < 3; k++) {
        workers.emplace_back(countUp, 4);   // スレッドを 3 つ作る
    }
    for (thread &t : workers) {
        t.join();                           // 3 つとも終わるのを待つ
    }
    cout << "counter = " << counter << endl;
    return 0;
}
