// const の unordered_map に [ ] で入れる（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    const unordered_map<string, int> m;
    m["a"] = 1;
    return 0;
}
