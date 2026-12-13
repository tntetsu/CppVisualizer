// map の要素（pair<const int, int>）を int で受ける（キーが const の pair と書く。ADR-040 で見つけた）
#include <map>
using namespace std;
int main() {
    map<int, int> m;
    for (int x : m) {
    }
    return 0;
}
