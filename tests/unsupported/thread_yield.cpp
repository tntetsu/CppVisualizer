// this_thread::yield はまだ（ADR-048）
#include <iostream>
#include <thread>
using namespace std;
int main() {
    this_thread::yield();
    cout << "ok" << endl;
    return 0;
}
