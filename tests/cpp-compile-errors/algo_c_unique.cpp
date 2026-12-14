// const の vector に unique（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    const vector<int> v = {1, 2};
    unique(v.begin(), v.end());
    return 0;
}
