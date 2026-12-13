// イテレーター（ADR-038）：int の要素の範囲を文字列で find する
#include <vector>
#include <algorithm>
#include <iterator>
using namespace std;
int main() {
    vector<int> v = {1};
    find(v.begin(), v.end(), "x");
    return 0;
}
