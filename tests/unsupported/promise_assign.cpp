// promise への代入はまだ（ADR-048 段階 2）
#include <iostream>
#include <future>
using namespace std;
int main() {
    promise<int> p;
    p = promise<int>();
    p.set_value(1);
    cout << p.get_future().get() << endl;
    return 0;
}
