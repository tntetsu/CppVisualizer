// unordered_map の要素（pair）を int で受ける（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_map<int, int> m;
    for (int x : m) {
    }
    return 0;
}
