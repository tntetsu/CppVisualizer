// vector には push_front がない（ADR-043。先頭に足すなら deque）
#include <vector>
using namespace std;
int main() {
    vector<int> v;
    v.push_front(1);
    return 0;
}
