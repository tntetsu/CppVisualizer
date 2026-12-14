// deque には capacity がない（ADR-043）
#include <deque>
using namespace std;
int main() {
    deque<int> d = {1, 2};
    return (int)d.capacity();
}
