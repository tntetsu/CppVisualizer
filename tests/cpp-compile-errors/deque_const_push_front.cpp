// const の deque には push_front できない（ADR-043）
#include <deque>
using namespace std;
int main() {
    const deque<int> d = {1};
    d.push_front(2);
    return 0;
}
