// condition_variable の wait_for はまだ（ADR-048 段階 2）
#include <iostream>
#include <mutex>
#include <condition_variable>
#include <chrono>
using namespace std;
mutex m;
condition_variable cv;
int main() {
    unique_lock<mutex> lk(m);
    cv.wait_for(lk, chrono::milliseconds(1));
    cout << "ok" << endl;
    return 0;
}
