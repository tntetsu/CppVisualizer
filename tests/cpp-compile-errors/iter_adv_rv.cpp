// イテレーター（ADR-038）：advance に v.begin()（変数でない）を渡す
#include <vector>
#include <algorithm>
#include <iterator>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    advance(v.begin(), 1);
    return 0;
}
