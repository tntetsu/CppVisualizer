// C++ の可変長引数（ADR-032）：string を ... に渡すのはまだ（g++ は通す）
#include <string>
using namespace std;
int f(int n, ...) {
    return n;
}
int main() {
    string s = "a";
    return f(1, s);
}
