// map<K, V, Cmp>（比べ方の型を書く）はまだ（キーの型の operator< で比べる。ADR-044）
#include <map>
#include <functional>
using namespace std;
int main() {
    map<int, int, greater<int>> m;
    m[1] = 2;
    return 0;
}
