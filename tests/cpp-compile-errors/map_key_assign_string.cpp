#include <map>
#include <string>
using namespace std;
int main() {
    map<string, int> m;
    m["a"] = 1;
    for (auto& p : m) {
        p.first = "b";
    }
    return 0;
}
