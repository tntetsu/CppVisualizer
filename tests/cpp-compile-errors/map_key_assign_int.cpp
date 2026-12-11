#include <map>
using namespace std;
int main() {
    map<int, int> m;
    m[1] = 1;
    for (auto& p : m) {
        p.first = 2;
    }
    return 0;
}
