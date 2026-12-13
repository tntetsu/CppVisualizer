// pair には std::hash がないので unordered_set の要素にできない（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
#include <utility>
int main() {
    unordered_set<pair<int, int>> s;
    return 0;
}
