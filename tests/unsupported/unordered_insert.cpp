// unordered_map の insert はまだ（map と同じ。m[k] = v か、あるかを count で調べてから入れる。ADR-040）
#include <unordered_map>
#include <string>
using namespace std;
int main() {
    unordered_map<string, int> m;
    m.insert({"a", 1});
    return 0;
}
