// gcd に bool を渡す（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    int g = gcd(true, 6);
    return 0;
}
