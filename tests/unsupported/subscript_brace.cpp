// map でない [ ] の中の { } はまだ（map の m[{1, 2}] は ADR-044 で動くようにした）
#include <vector>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    return v[{1}];
}
