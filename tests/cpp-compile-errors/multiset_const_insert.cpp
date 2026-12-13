// const の multiset に insert はできない（ADR-042）
#include <set>
using namespace std;
int count_all(const multiset<int> &ms) {
    ms.insert(1);
    return (int)ms.size();
}
int main() {
    multiset<int> ms;
    return count_all(ms);
}
