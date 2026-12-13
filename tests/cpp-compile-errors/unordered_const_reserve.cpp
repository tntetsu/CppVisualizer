// const の unordered_set の reserve（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    const unordered_set<int> s;
    s.reserve(10);
    return 0;
}
