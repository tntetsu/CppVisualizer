// accumulate の最初の値を "" にして string を足す（よくある書き間違い）（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<string> v = {"a", "b"};
    string s = accumulate(v.begin(), v.end(), "");
    return 0;
}
