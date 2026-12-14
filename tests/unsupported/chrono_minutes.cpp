// chrono::minutes・hours はまだ（段階 1 は nanoseconds〜seconds。ADR-048）
#include <iostream>
#include <thread>
#include <chrono>
using namespace std;
int main() {
    this_thread::sleep_for(chrono::minutes(0));
    cout << "ok" << endl;
    return 0;
}
