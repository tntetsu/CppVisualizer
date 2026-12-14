// promise の set_exception はまだ（ADR-048 段階 2。例外を作る make_exception_ptr が要る）
#include <iostream>
#include <future>
#include <exception>
#include <stdexcept>
using namespace std;
int main() {
    promise<int> p;
    future<int> f = p.get_future();
    p.set_exception(make_exception_ptr(runtime_error("x")));
    try {
        f.get();
    } catch (const exception &e) {
        cout << e.what() << endl;
    }
    return 0;
}
