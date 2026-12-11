#include <map>
#include <string>
#include <vector>
using namespace std;
int main() {
    map<string, int> m;
    m["a"] = 1;
    for (const auto& [k, v] : m) {
        v = 2;
    }
    return 0;
}
