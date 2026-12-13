// イテレーター（ADR-038）：範囲を入れる v.insert(位置, first, last) はまだ
#include <iostream>
#include <vector>
using namespace std;
int main() {
    vector<int> v = {1, 2};
    vector<int> w = {3, 4};
    v.insert(v.end(), w.begin(), w.end());
    cout << v.size() << endl;
    return 0;
}
