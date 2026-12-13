// unordered_set のイテレーターを int に入れる（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_set<int> s;
    unordered_set<int>::iterator it = s.begin();
    int x = it;
    return 0;
}
