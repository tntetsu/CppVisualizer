// gcd に小数を渡す（ADR-045）
#include <vector>
#include <string>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
    int g = gcd(4.0, 6);
    return 0;
}
