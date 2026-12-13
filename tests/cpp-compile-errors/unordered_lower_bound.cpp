// unordered_map には lower_bound がない（並んでいない）（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_map<string, int> m;
    auto it = m.lower_bound("a");
    return 0;
}
