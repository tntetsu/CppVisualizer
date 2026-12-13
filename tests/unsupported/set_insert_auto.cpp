// set の insert の戻り値を auto で受ける（まだ。前は誤った誤りだった。ADR-042 で見つけた）
#include <set>
using namespace std;
int main() {
    set<int> s;
    auto r = s.insert(2);
    return r.second ? 0 : 1;
}
