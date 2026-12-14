// set のイテレーターの範囲から vector を作る（まだ。前は誤った誤りだった。ADR-043 で見つけた）
#include <set>
#include <vector>
using namespace std;
int main() {
    set<int> s = {3, 1};
    vector<int> v(s.begin(), s.end());
    return v[0];
}
