// atomic<double> はまだ（段階 1 は整数と bool の atomic。ADR-048）
#include <iostream>
#include <thread>
#include <mutex>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
int main() {
    atomic<double> d(1.5);
    cout << d.load() << endl;
    return 0;
}
