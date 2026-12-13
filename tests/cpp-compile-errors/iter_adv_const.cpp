// イテレーター（ADR-038）：const のイテレーターを advance で動かす
#include <vector>
#include <algorithm>
#include <iterator>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    const auto it = v.begin();
    advance(it, 1);
    return 0;
}
