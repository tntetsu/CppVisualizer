// remove の値が要素と比べられない（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    auto it = remove(v.begin(), v.end(), "a");
    return 0;
}
