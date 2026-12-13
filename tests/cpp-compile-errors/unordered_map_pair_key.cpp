// pair には std::hash がないので unordered_map のキーにできない（ADR-040）
#include <unordered_map>
#include <unordered_set>
#include <string>
using namespace std;
#include <utility>
int main() {
    unordered_map<pair<int, int>, int> m;
    return 0;
}
