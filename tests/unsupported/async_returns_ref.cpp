// 参照を返す関数の std::async はまだ（ADR-048 段階 2）
#include <iostream>
#include <future>
using namespace std;
int g = 3;
int &ref_of() { return g; }
int main() {
    auto f = async(ref_of);
    cout << f.get() << endl;
    return 0;
}
