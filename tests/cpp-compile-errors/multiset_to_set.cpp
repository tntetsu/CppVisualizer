// multiset は set に変換できない（ADR-042）
#include <set>
using namespace std;
int main() {
    multiset<int> ms = {1, 1};
    set<int> s = ms;
    return (int)s.size();
}
