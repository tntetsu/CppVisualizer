// transform の書き込む先が const（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    const vector<int> w = {0, 0};
    transform(v.begin(), v.end(), w.begin(), [](int x) { return x; });
    return 0;
}
