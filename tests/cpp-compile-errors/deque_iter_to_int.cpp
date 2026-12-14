// deque のイテレーターは int に変換できない（ADR-043）
#include <deque>
using namespace std;
int main() {
    deque<int> d = {1, 2};
    int x = d.begin();
    return x;
}
