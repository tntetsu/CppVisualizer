// pair のキーの { } の要素の数が多すぎる（ADR-044）
#include <map>
#include <utility>
using namespace std;
int main() {
    map<pair<int, int>, int> m;
    m[{1, 2, 3}] = 4;
    return 0;
}
