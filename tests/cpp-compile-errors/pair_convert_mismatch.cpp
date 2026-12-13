// pair（ADR-033）：first の型が変換できない（g++ は同じ所を [...] と書く）
#include <iostream>
#include <utility>
#include <map>
#include <string>
using namespace std;
int main() {
    pair<string, int> p = make_pair(1, 2);
    cout << p.second << endl;
    return 0;
}
