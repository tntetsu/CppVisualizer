// const の vector に fill（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    const vector<int> v = {1, 2};
    fill(v.begin(), v.end(), 0);
    return 0;
}
