// 名前の前の ::（::toupper）はまだ（前は「:: の前に式が必要です」という誤った構文エラーだった。ADR-045）
#include <iostream>
#include <string>
#include <algorithm>
#include <cctype>
using namespace std;
int main() {
    string s = "abc";
    transform(s.begin(), s.end(), s.begin(), ::toupper);
    cout << s << endl;
    return 0;
}
