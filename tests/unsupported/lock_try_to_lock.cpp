// unique_lock の try_to_lock はまだ（ADR-048 段階 2）
#include <iostream>
#include <mutex>
using namespace std;
mutex m;
int main() {
    unique_lock<mutex> lk(m, try_to_lock);
    cout << lk.owns_lock() << endl;
    return 0;
}
