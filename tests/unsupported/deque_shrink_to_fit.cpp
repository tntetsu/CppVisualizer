// deque の shrink_to_fit（まだ。ADR-043）
#include <deque>
using namespace std;
int main() {
    deque<int> d = {1, 2};
    d.shrink_to_fit();
    return d[0];
}
