// スレッド（ADR-048）：参照の引数に、std::ref を付けずに変数を渡す
#include <iostream>
#include <thread>
using namespace std;

void add(int &total, int n) {
    total += n;
}

int main() {
    int total = 0;
    thread t(add, total, 5);
    t.join();
    return 0;
}
