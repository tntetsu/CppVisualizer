// unordered_set のイテレーターを < で比べられない（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_set<int> s;
    bool b = s.begin() < s.end();
    return 0;
}
