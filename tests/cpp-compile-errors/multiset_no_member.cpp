// multiset には top がない（ADR-042）
#include <set>
using namespace std;
int main() {
    multiset<int> ms = {1, 1};
    ms.top();
    return 0;
}
