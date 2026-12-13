// unordered_map のイテレーターの後置の --（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_map<int, int> m;
    auto it = m.begin();
    it--;
    return 0;
}
