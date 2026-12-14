// vector どうしの ==（まだ。前は誤った誤りだった。ADR-043 で見つけた）
#include <vector>
using namespace std;
int main() {
    vector<int> a = {1}, b = {1};
    return a == b ? 0 : 1;
}
