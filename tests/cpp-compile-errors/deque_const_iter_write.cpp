// const_iterator の指す要素は書き換えられない（ADR-043）
#include <deque>
using namespace std;
int main() {
    deque<int> d = {1, 2};
    auto it = d.cbegin();
    *it = 3;
    return 0;
}
