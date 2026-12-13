// unordered_map のイテレーターに足し算はない（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_map<string, int> m;
    auto it = m.begin();
    auto jt = it + 1;
    return 0;
}
