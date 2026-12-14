// 範囲を調べるアルゴリズム（ADR-038）：string の要素の範囲を数で count する（g++ は operator== の誤り）
#include <vector>
#include <string>
#include <algorithm>
using namespace std;
int main() {
    vector<string> v = {"a"};
    count(v.begin(), v.end(), 1);
    return 0;
}
