// unordered_set にないメソッド（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
int main() {
    unordered_set<int> s;
    s.push_back(1);
    return 0;
}
