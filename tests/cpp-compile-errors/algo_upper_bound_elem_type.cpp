// 範囲を調べるアルゴリズム（ADR-038）：pair の要素の範囲を数で upper_bound する（g++ は値が左の operator< の誤り）
#include <vector>
#include <utility>
#include <algorithm>
using namespace std;
int main() {
    vector<pair<int, int>> v = {{1, 2}};
    upper_bound(v.begin(), v.end(), 1);
    return 0;
}
