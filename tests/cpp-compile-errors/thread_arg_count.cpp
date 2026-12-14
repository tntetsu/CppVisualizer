// スレッド（ADR-048）：関数の引数の数と、渡した値の数が合わない
#include <iostream>
#include <thread>
using namespace std;

void work(int id) {
    cout << id << endl;
}

int main() {
    thread t(work);
    t.join();
    return 0;
}
