// イテレーター（ADR-038）：const_iterator の it[1] に代入する
#include <vector>
#include <algorithm>
#include <iterator>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    vector<int>::const_iterator it = v.begin();
    it[1] = 3;
    return 0;
}
