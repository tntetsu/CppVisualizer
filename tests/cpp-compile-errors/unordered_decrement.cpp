// unordered_set のイテレーターは -- で戻れない（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_set<int> s = {1, 2};
    auto it = s.end();
    --it;
    return 0;
}
