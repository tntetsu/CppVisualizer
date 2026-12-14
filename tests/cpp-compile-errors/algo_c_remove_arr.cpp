// const の配列に remove（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    const int a[2] = {1, 2};
    remove(a, a + 2, 1);
    return 0;
}
