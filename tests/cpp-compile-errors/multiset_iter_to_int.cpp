// multiset のイテレーターは int に入らない（g++ の型の書き方。ADR-042）
#include <set>
using namespace std;
int main() {
    multiset<int> ms = {1, 1};
    multiset<int>::iterator it = ms.begin();
    int x = it;
    return x;
}
