// future_error を自分で作ることはまだ（ADR-048 段階 2。ライブラリが投げたものは捕まえられる）
#include <iostream>
#include <future>
using namespace std;
int main() {
    try {
        throw future_error(future_errc::no_state);
    } catch (const future_error &e) {
        cout << "caught" << endl;
    }
    return 0;
}
