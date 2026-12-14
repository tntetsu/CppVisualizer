// deque は vector に変換できない（ADR-043）
#include <deque>
#include <vector>
using namespace std;
int main() {
    deque<int> d = {1, 2};
    vector<int> v = d;
    return (int)v.size();
}
