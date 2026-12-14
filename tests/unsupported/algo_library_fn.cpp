// 標準ライブラリの関数（isdigit）を、そのまま関数として渡すことはまだ（ラムダ式で包む。ADR-045）
#include <string>
#include <algorithm>
#include <ctype.h>
int main() {
    std::string s = "a1b2";
    return (int)std::count_if(s.begin(), s.end(), isdigit);
}
