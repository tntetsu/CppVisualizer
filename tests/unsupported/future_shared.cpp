// shared_future はまだ（ADR-048 段階 2）
#include <iostream>
#include <future>
using namespace std;
int main() {
    promise<int> p;
    shared_future<int> f = p.get_future().share();
    p.set_value(1);
    cout << f.get() << endl;
    return 0;
}
